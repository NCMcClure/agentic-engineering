// The camera move in Blender's and Unreal's terms, with neither installed: the
// conversions against the numbers two probes read back from the real tools
// (Unreal 5.8.3, Blender 5.2.2 LTS), each tool's read-back turned neutral again
// and verified, the argument lists, a run judged by its result file alone, the
// `camera` command, and the two Python scripts read as text, compiled, and run
// once against stand-ins for `bpy` and `unreal`. Every folder is a temp one.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { tempDir, write } from "./design-fixtures.mjs";
import { sample } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera.mjs";
import { contentHash } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera-library.mjs";
import * as native from "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera-native.mjs";
import * as dcc from "../../../plugins/agentic-engineering/skills/design/scripts/lib/dcc.mjs";
import * as camera from "../../../plugins/agentic-engineering/skills/design/scripts/commands/camera.mjs";

const DESIGN = path.join(import.meta.dirname, "../../../plugins/agentic-engineering/skills/design");
const SOURCES = ["scripts/lib/camera-native.mjs", "scripts/lib/dcc.mjs", "scripts/commands/camera.mjs"].map((f) => path.join(DESIGN, f));
const PY = { blender: path.join(DESIGN, "scripts/dcc/camera_blender.py"), unreal: path.join(DESIGN, "scripts/dcc/camera_unreal.py") };
const read = (f) => fs.readFileSync(f, "utf8");
const close = (got, want, eps, what) => assert.ok(Math.abs(got - want) <= eps, `${what}: got ${got}, want ${want} within ${eps}`);

/** The acceptance move both probes applied and read back. */
const ACCEPTANCE = Object.freeze({
  schema: 1, kind: "move", name: "acceptance", fps: [24, 1], duration: 4, sensor: [36, 20.25],
  channels: {
    x: 0, z: 1.6, pitch: -2, roll: 0, aperture: 2.8,
    y: { keys: [{ t: 0, v: -6, out: { bezier: [0.42, 0, 0.58, 1] } }, { t: 4, v: -2.5 }] },
    yaw: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 8 }] },
    focal: { keys: [{ t: 0, v: 35, out: "linear" }, { t: 2, v: 35, out: { bezier: [0, 0, 0.58, 1] } }, { t: 4, v: 50 }] },
    focus: { keys: [{ t: 0, v: 6, out: "ease-in-out" }, { t: 4, v: 2.5 }] },
  },
});
const withChannels = (over, extra = {}) => ({ ...ACCEPTANCE, ...extra, channels: { ...ACCEPTANCE.channels, ...over } });

// What Unreal 5.8.3 gave back at t = 0..4 s (frames 0, 24, 48, 72, 96): its own centimetres and rotator, the
// component's focal length, focus in metres as the probe reported it, and f/2.8 as a 32-bit float.
const UNREAL_READ = [
  { frame: 0, loc: [-600, 0, 160], rot: [0, -2.0000000000000004, 0], focal: 35, focus: 6 },
  { frame: 24, loc: [-554.793325436384, 0, 160], rot: [6.2158073641341665e-18, -2.0000000000000004, -2], focal: 35, focus: 5.547933349609375 },
  { frame: 48, loc: [-425, 0, 160], rot: [1.2431614728268333e-17, -2, -4], focal: 35, focus: 4.25 },
  { frame: 72, loc: [-295.2066800213564, 0, 160], rot: [1.2431614728268333e-17, -1.9999999999999993, -6.000000000000001], focal: 45.26964569091797, focus: 2.952066650390625 },
  { frame: 96, loc: [-250, 0, 160], rot: [2.4863229456536666e-17, -1.9999999999999996, -7.999999999999998], focal: 50, focus: 2.5 },
];
const F32_2_8 = 2.799999952316284;
const unrealSamples = (rows = UNREAL_READ) => rows.map((r) => ({ frame: r.frame, values: {
  "Location.X": r.loc[0], "Location.Y": r.loc[1], "Location.Z": r.loc[2], "Rotation.X": r.rot[0], "Rotation.Y": r.rot[1], "Rotation.Z": r.rot[2],
  CurrentFocalLength: r.focal, ManualFocusDistance: r.focus * 100, CurrentAperture: F32_2_8 } }));
const unrealResult = (samples = unrealSamples(), readback = {}) => ({ schema: 1, ok: true, tool: "unreal", version: "5.8.3", measuredOn: "5.8.3", created: { camera: "ShotCam" },
  readback: { samples, keys: {}, playback: { start: 0, end: 97 }, cut: [[0, 97, "ShotCam"]], ...readback }, render: null, warnings: [], error: null });

// What Blender 5.2.2 gave back at the same times (frames 1, 25, 49, 73, 97), already as neutral values, and the
// camera's world axes at t = 0 exactly as its evaluated matrix held them.
const BLENDER_READ = [
  { frame: 1, y: -6, yaw: 0, pitch: -1.9999956620002055, roll: 0, focal: 35, focus: 6 },
  { frame: 25, y: -5.547933101654053, yaw: 1.9999998833900003, pitch: -1.9999956620002055, roll: -8.671138594742751e-8, focal: 35, focus: 5.547933101654053 },
  { frame: 49, y: -4.25, yaw: 4.000000049624126, pitch: -1.9999956620002055, roll: -1.7342277189485502e-7, focal: 35, focus: 4.25 },
  { frame: 73, y: -2.9520668983459473, yaw: 6.000000397398417, pitch: -1.9999956620002055, roll: -2.534640512309419e-7, focal: 45.269561767578125, focus: 2.9520668983459473 },
  { frame: 97, y: -2.5, yaw: 7.99999961900746, pitch: -1.9999956620002055, roll: 8.004127933608693e-8, focal: 50, focus: 2.5 },
];
const BLENDER_T0 = { forward: [0, 0.9993908405303955, -0.03489949554204941], up: [0, 0.03489949554204941, 0.9993908405303955], right: [1, 0, 0] };
const F32_1_6 = 1.600000023841858;
const blenderSamples = (rows = BLENDER_READ) => rows.map((r) => ({ frame: r.frame, lens: r.focal, focus: r.focus, fstop: F32_2_8,
  matrix: native.toBlenderMatrix({ x: 0, y: r.y, z: F32_1_6, yaw: r.yaw, pitch: r.pitch, roll: r.roll }) }));
const blenderResult = (samples = blenderSamples()) => ({ schema: 1, ok: true, tool: "blender", version: "5.2.2 LTS", measuredOn: "5.2.2 LTS", created: [],
  readback: { frameStart: 1, frameEnd: 97, samples, keys: {} }, render: null, warnings: [], error: null });

// ---- the conversions -------------------------------------------------------------------------

test("toUnreal gives the keys Unreal stored for the acceptance move: centimetres, weights 0.672 and 0.336, zero tangents, an exclusive end", () => {
  const u = native.toUnreal(ACCEPTANCE);
  assert.deepEqual([u.tool, u.displayRate, u.tickResolution, u.playback, u.sensor], ["unreal", [24, 1], 24000, { start: 0, end: 97 }, [36, 20.25]]);
  assert.deepEqual(Object.keys(u.transform), ["Location.X", "Location.Y", "Location.Z", "Rotation.X", "Rotation.Y", "Rotation.Z"]);
  const [a, b] = u.transform["Location.X"];
  assert.deepEqual([a.frame, a.sub, a.tick, a.value, a.interp, a.weightMode], [0, 0, 0, -600, "cubic", "leave"]);
  assert.deepEqual([b.frame, b.sub, b.tick, b.value, b.interp, b.weightMode], [96, 0, 96000, -250, "cubic", "arrive"]);
  close(a.leave.weight, 0.672, 1e-12, "the leave weight"); close(b.arrive.weight, 0.672, 1e-12, "the arrive weight");
  assert.deepEqual([a.leave.tangent, a.arrive, b.arrive.tangent, b.leave], [0, { tangent: 0, weight: 0 }, 0, { tangent: 0, weight: 0 }]);
  // neutral x and z do not move: one linear key each, on the swapped axes
  assert.deepEqual(u.transform["Location.Y"].map((k) => [k.frame, k.value, k.interp, k.weightMode]), [[0, 0, "linear", "none"]]);
  assert.deepEqual(u.transform["Location.Z"].map((k) => [k.frame, k.value]), [[0, 160]]);
  assert.deepEqual(u.transform["Rotation.X"].map((k) => k.value), [0]);
  assert.deepEqual(u.transform["Rotation.Y"].map((k) => k.value), [-2]);
  assert.deepEqual(u.transform["Rotation.Z"].map((k) => [k.frame, k.value, k.interp, k.weightMode]), [[0, 0, "linear", "none"], [96, -8, "linear", "none"]]);
  const byProperty = Object.fromEntries(u.floats.map((f) => [f.property, f.keys]));
  assert.deepEqual(Object.keys(byProperty), ["CurrentFocalLength", "FocusSettings.ManualFocusDistance", "CurrentAperture"]);
  // the stored focal keys: [0, 35, LINEAR, NONE] [48, 35, CUBIC, LEAVE, weight 0] [96, 50, CUBIC, ARRIVE, weight 0.336]
  assert.deepEqual(byProperty.CurrentFocalLength.map((k) => [k.frame, k.value, k.interp, k.weightMode]), [[0, 35, "linear", "none"], [48, 35, "cubic", "leave"], [96, 50, "cubic", "arrive"]]);
  assert.deepEqual(byProperty.CurrentFocalLength[1].leave, { tangent: 0, weight: 0 }, "a zero-length handle is a zero weight, which Unreal stores exactly");
  close(byProperty.CurrentFocalLength[2].arrive.weight, 0.336, 1e-12, "the focal arrive weight");
  const focus = byProperty["FocusSettings.ManualFocusDistance"];
  assert.deepEqual(focus.map((k) => [k.frame, k.value, k.weightMode]), [[0, 600, "leave"], [96, 250, "arrive"]]);
  close(focus[0].leave.weight, 0.672, 1e-12, "the focus leave weight");
  assert.deepEqual(byProperty.CurrentAperture.map((k) => k.value), [2.8]);
  assert.deepEqual(u.lens, { focalRange: [4, 1000], fstopRange: [1.2, 22] });
  assert.deepEqual(u.warnings, []);
});

test("a weight's time part is seconds x tick resolution / 60000, and a tangent is value per tick", () => {
  close(native.toUnreal(ACCEPTANCE, { tickResolution: 48000 }).transform["Location.X"][0].leave.weight, 1.344, 1e-12, "the weight at 48000 ticks");
  close(native.toUnreal(ACCEPTANCE, { tickResolution: 60000 }).transform["Location.X"][0].leave.weight, 1.68, 1e-12, "at 60000 ticks the time part is plain seconds");
  // a sloped handle: (0.25, 0.1) on a 4 s, 350 cm segment leaves at 35 cm over 1 s
  const u = native.toUnreal(withChannels({ y: { keys: [{ t: 0, v: -6, out: { bezier: [0.25, 0.1, 0.25, 1] } }, { t: 4, v: -2.5 }] } }));
  const [a, b] = u.transform["Location.X"];
  close(a.leave.tangent, 35 / 24000, 1e-15, "the leave tangent, in centimetres per tick");
  close(a.leave.weight, Math.hypot(1 * 0.4, 35), 1e-12, "the leave weight");
  assert.equal(b.arrive.tangent, 0);
  close(b.arrive.weight, 3 * 0.4, 1e-12, "the arrive weight");
  assert.throws(() => native.toUnreal(ACCEPTANCE, { tickResolution: 0 }), /tickResolution/);
});

test("Unreal keys: a middle key is weighted on both sides, a hold is constant, a sub-frame key is a frame plus a fraction", () => {
  const eio = { bezier: [0.42, 0, 0.58, 1] };
  const u = native.toUnreal(withChannels({
    y: { keys: [{ t: 0, v: 0, out: eio }, { t: 2, v: 1, out: eio }, { t: 4, v: 3 }] },
    z: { keys: [{ t: 0, v: 1, out: "hold" }, { t: 2, v: 2, out: "linear" }, { t: 4, v: 3 }] },
    x: { keys: [{ t: 0, v: 0 }, { t: 2 + 1 / 48, v: 1 }, { t: 4, v: 2 }] },
  }));
  assert.deepEqual(u.transform["Location.X"].map((k) => k.weightMode), ["leave", "both", "arrive"]);
  assert.deepEqual(u.transform["Location.Z"].map((k) => k.interp), ["constant", "linear", "linear"]);
  const mid = u.transform["Location.Y"][1];
  assert.deepEqual([mid.frame, mid.sub, mid.tick], [48, 0.5, 48500], "frame 48.5 is tick 48500, as the probe stored it");
  // a bezier that ends where a linear segment starts: the key carries the arrive side and the next segment's interpolation
  const mixed = native.toUnreal(withChannels({ y: { keys: [{ t: 0, v: 0, out: eio }, { t: 2, v: 1, out: "linear" }, { t: 4, v: 3 }] } })).transform["Location.X"];
  assert.deepEqual(mixed.map((k) => [k.interp, k.weightMode]), [["cubic", "leave"], ["linear", "arrive"], ["linear", "none"]]);
});

test("a key between ticks, and a vertical handle, are warned about and never hidden", () => {
  const off = native.toUnreal(withChannels({ x: { keys: [{ t: 0, v: 0 }, { t: 1.00001, v: 1 }, { t: 4, v: 2 }] } }));
  assert.match(off.warnings.join("\n"), /Location\.Y: the key at 1\.00001 s falls between ticks/);
  const vertical = native.toUnreal(withChannels({ y: { keys: [{ t: 0, v: 0, out: { bezier: [0, 0.5, 0.58, 1] } }, { t: 4, v: 1 }] } }));
  assert.match(vertical.warnings.join("\n"), /vertical handle/);
});

test("toBlender gives the keys Blender stored for the acceptance move: frames from 1, the stored handles, 88 degrees in radians", () => {
  const b = native.toBlender(ACCEPTANCE);
  assert.deepEqual([b.tool, b.fps, b.fpsBase, b.frameStart, b.frameEnd, b.sensor, b.form], ["blender", 24, 1, 1, 97, [36, 20.25], "A"]);
  assert.deepEqual(b.objects.map((o) => [o.role, o.parent, o.rotationMode]), [["camera", null, "XYZ"]]);
  assert.deepEqual(b.slots.map((s) => [s.on, s.idType, s.group, s.curves.map((c) => `${c.path}[${c.index}]`).join(" ")]), [
    ["camera", "OBJECT", "Object Transforms", "location[0] location[1] location[2] rotation_euler[0] rotation_euler[1] rotation_euler[2]"],
    ["data", "CAMERA", null, "lens[0] dof.focus_distance[0] dof.aperture_fstop[0]"],
  ]);
  const curve = (on, name) => b.slots.find((s) => s.on === on).curves.find((c) => `${c.path}[${c.index}]` === name).keys;
  const f32 = 1e-5;
  // location[1] as stored: co (1, -6) right handle (41.32, -6); co (97, -2.5) left handle (56.68, -2.5)
  const y = curve("camera", "location[1]");
  assert.deepEqual(y.map((k) => [k.frame, k.value, k.interp]), [[1, -6, "BEZIER"], [97, -2.5, "LINEAR"]]);
  close(y[0].right[0], 41.31999969482422, f32, "the first handle's frame"); assert.equal(y[0].right[1], -6);
  close(y[1].left[0], 56.68000030517578, f32, "the second handle's frame"); assert.equal(y[1].left[1], -2.5);
  // lens as stored: (1, 35) linear, (49, 35) bezier, (97, 50) with its left handle at (76.84, 50)
  const lens = curve("data", "lens[0]");
  assert.deepEqual(lens.map((k) => [k.frame, k.value, k.interp]), [[1, 35, "LINEAR"], [49, 35, "BEZIER"], [97, 50, "LINEAR"]]);
  assert.deepEqual(lens[1].right, [49, 35], "the zero-length handle is written on its key (Blender then stores it 0.001 frame out)");
  close(lens[2].left[0], 76.83999633789062, f32, "the focal handle's frame"); assert.equal(lens[2].left[1], 50);
  const focus = curve("data", "dof.focus_distance[0]");
  close(focus[0].right[0], 41.32, 1e-9, "the focus handle"); assert.deepEqual([focus[0].value, focus[1].value, focus[1].left[1]], [6, 2.5, 2.5]);
  // rotation_euler: (88 deg, 0, yaw); the stored values are 1.535889744758606 and 0.13962633907794952
  const rx = curve("camera", "rotation_euler[0]");
  assert.deepEqual(rx.map((k) => k.frame), [1, 97], "a channel that never changes is keyed at both ends");
  close(rx[0].value, 1.5358897, 5e-8, "rotation_euler[0]"); close(rx[0].value, 1.535889744758606, 1e-7, "rotation_euler[0] as stored");
  assert.deepEqual(curve("camera", "rotation_euler[1]").map((k) => k.value), [0, 0]);
  const rz = curve("camera", "rotation_euler[2]");
  assert.equal(rz[0].value, 0); close(rz[1].value, 0.13962633907794952, 1e-8, "8 degrees of yaw in radians");
  assert.deepEqual(curve("data", "dof.aperture_fstop[0]").map((k) => [k.frame, k.value]), [[1, 2.8], [97, 2.8]]);
  assert.equal(b.warnings.length, 1, "one warning, for the focal segment");
  assert.match(b.warnings[0], /lens\[0\]: the segment from 2 s has a zero-length handle, which Blender stores a thousandth of a frame out/);
});

test("a move with roll takes form C (an aim empty in YXZ with a child camera); one without takes form A", () => {
  assert.equal(native.toBlender(ACCEPTANCE).form, "A");
  assert.equal(native.toBlender(withChannels({ roll: { keys: [{ t: 0, v: 0 }, { t: 4, v: 0 }] } })).form, "A", "keys that are all zero are still no roll");
  const c = native.toBlender(withChannels({ roll: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 10 }] }, pitch: 20 }));
  assert.equal(c.form, "C");
  assert.deepEqual(c.objects.map((o) => [o.role, o.parent, o.rotationMode]), [["aim", null, "YXZ"], ["camera", "aim", "XYZ"]]);
  assert.deepEqual(c.objects[1].location, [0, 0, 0]);
  assert.deepEqual(c.objects[1].rotation, [Math.PI / 2, 0, 0], "the child camera is fixed at (90 deg, 0, 0)");
  assert.deepEqual(c.slots.map((s) => [s.on, s.idType]), [["aim", "OBJECT"], ["data", "CAMERA"]], "the aim carries every transform curve; the camera object carries none");
  const curve = (name) => c.slots[0].curves.find((k) => `${k.path}[${k.index}]` === name).keys;
  close(curve("rotation_euler[0]")[0].value, 20 * Math.PI / 180, 1e-12, "the aim's X is pitch, with no 90 degrees added");
  close(curve("rotation_euler[1]")[1].value, -10 * Math.PI / 180, 1e-12, "the aim's Y is minus roll");
  // the matrix that form stands for is the neutral one: roll +10 raises the camera's right side
  const m = native.toBlenderMatrix({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 10 });
  const col = (k) => [m[0][k], m[1][k], m[2][k]];
  close(col(1)[0], -0.1736481776669303, 1e-12, "up x"); close(col(1)[2], 0.984807753012208, 1e-12, "up z");
  close(col(0)[2], 0.1736481776669303, 1e-12, "right z");
});

test("yaw past a full turn stays unwrapped in both conversions", () => {
  const turn = withChannels({ yaw: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 540 }] } });
  assert.deepEqual(native.toUnreal(turn).transform["Rotation.Z"].map((k) => k.value), [0, -540], "the probe stored (96, -540) and read -540 back");
  const rz = native.toBlender(turn).slots[0].curves.find((c) => c.path === "rotation_euler" && c.index === 2).keys;
  close(rz[1].value, 3 * Math.PI, 1e-12, "540 degrees is 3 pi radians, not pi");
});

test("a rate of [24000, 1001] is Blender's fps 24 with fps_base 1.001, and Unreal's display rate as written", () => {
  assert.deepEqual(native.blenderRate([24000, 1001]), { fps: 24, fpsBase: 1.001 });
  assert.deepEqual(native.blenderRate([30000, 1001]), { fps: 30, fpsBase: 1.001 });
  assert.deepEqual(native.blenderRate([25, 1]), { fps: 25, fpsBase: 1 });
  const ntsc = { ...ACCEPTANCE, fps: [24000, 1001], duration: 1001 / 1000, channels: { x: 0, y: -6, z: 1.6, yaw: 0, pitch: 0, roll: 0, focal: 35, focus: 6, aperture: 2.8 } };
  const b = native.toBlender(ntsc, { frameStart: 10 });
  assert.deepEqual([b.fps, b.fpsBase, b.frameStart, b.frameEnd], [24, 1.001, 10, 34], "24 frames after frame 10");
  const u = native.toUnreal(ntsc);
  assert.deepEqual([u.displayRate, u.playback], [[24000, 1001], { start: 0, end: 25 }]);
  assert.deepEqual(u.warnings, [], "24000 ticks a second is 1001 ticks a frame at this rate");
});

test("a sampled channel, which is what a rig compiles to, becomes one linear key per step", () => {
  const step = 1 / 24;
  const sampled = withChannels({ x: { samples: { step, v: Array.from({ length: 97 }, (_, i) => i / 96) } } });
  const ux = native.toUnreal(sampled).transform["Location.Y"];
  assert.equal(ux.length, 97);
  assert.deepEqual(ux.slice(0, 3).map((k) => [k.frame, k.sub, k.interp]), [[0, 0, "linear"], [1, 0, "linear"], [2, 0, "linear"]]);
  close(ux[96].value, 100, 1e-9, "the last sample, in centimetres");
  const bx = native.toBlender(sampled).slots[0].curves[0].keys;
  assert.deepEqual([bx.length, bx[0].frame, bx[96].frame, bx[5].interp], [97, 1, 97, "LINEAR"]);
  const rig = { ...ACCEPTANCE, channels: { ...ACCEPTANCE.channels }, rig: [{ type: "orbit", target: [0, 0, 1.5], radius: 4, sweep: 400 }] };
  for (const c of ["x", "y", "z", "yaw", "pitch"]) delete rig.channels[c];
  const orbit = native.toUnreal(rig);
  assert.equal(orbit.transform["Rotation.Z"].length, 97, "an orbit is compiled to keys in Node, so no rail, crane or constraint is used in the tool");
  close(orbit.transform["Rotation.Z"][96].value, -400, 1e-9, "its yaw runs past a turn");
});

test("an unsound move is refused by both conversions, naming the problem", () => {
  const bad = { ...ACCEPTANCE, channels: { ...ACCEPTANCE.channels, yaw: "fast" } };
  assert.throws(() => native.toUnreal(bad), /the move is unsound: .*yaw/);
  assert.throws(() => native.toBlender(bad), /the move is unsound: .*yaw/);
});

// ---- read-back -------------------------------------------------------------------------------

test("fromUnreal turns Unreal's own values back: the probe's five samples are the move's, within the tolerances", () => {
  const got = native.fromUnreal(unrealSamples()[1].values);
  close(got.y, -5.54793325436384, 1e-12, "y is Location.X over 100"); assert.equal(got.x, 0); assert.equal(got.z, 1.6);
  assert.equal(got.yaw, 2, "yaw is minus Rotation.Z"); close(got.focus, 5.547933349609375, 1e-12, "focus is centimetres over 100");
  assert.deepEqual(native.fromUnreal({ location: [100, 200, 300], rotation: { roll: -10, pitch: 5, yaw: -30 }, focal: 35, focus: 250, aperture: 4 }),
    { x: 2, y: 1, z: 3, yaw: 30, pitch: 5, roll: 10, focal: 35, focus: 2.5, aperture: 4 }, "an actor read through a sequence player converts the same way");
  // the second probe's roll: Rotation.X = -10 written for neutral +10, and read back as roll -10
  assert.equal(native.fromUnreal({ location: [0, 0, 0], rotation: { roll: -9.999999999999998, pitch: 0, yaw: 0 } }).roll, 9.999999999999998);
  const v = native.verify(ACCEPTANCE, unrealResult());
  assert.deepEqual([v.ok, v.checked, v.problems], [true, 5, []]);
  assert.ok(v.worst.y.error < 1.4e-7 && v.worst.focal.error < 2.3e-6 && v.worst.focus.error < 3.1e-7 && v.worst.aperture.error < 4.8e-8, "the errors are the ones the probe measured");
});

test("verify fails Unreal's read-back when y is 1 mm off, when yaw was wrapped, and when the sequence could not show the camera", () => {
  const off = structuredClone(unrealSamples()); off[1].values["Location.X"] += 0.1;
  const v = native.verify(ACCEPTANCE, unrealResult(off));
  assert.equal(v.ok, false);
  assert.match(v.problems.join("\n"), /^y is off by 1\.00e-3 m at 1 s \(frame 24\).*the tolerance is 0\.00001 m/m);
  const turn = withChannels({ yaw: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 540 }] } });
  const at = (frame, rz) => ({ frame, values: { ...unrealSamples()[0].values, "Location.X": 100 * sample(turn, frame / 24).y, "Rotation.Z": rz,
    CurrentFocalLength: sample(turn, frame / 24).focal, ManualFocusDistance: 100 * sample(turn, frame / 24).focus } });
  assert.equal(native.verify(turn, unrealResult([at(0, 0), at(96, -540)])).ok, true, "the channel keeps -540");
  assert.match(native.verify(turn, unrealResult([at(0, 0), at(96, 180)])).problems.join("\n"), /^yaw is off by/m, "a channel that came back wrapped is a different move");
  assert.match(native.verify(ACCEPTANCE, unrealResult(unrealSamples(), { playback: { start: 0, end: 96 } })).problems.join("\n"), /plays 0 to 96 \(end exclusive\), and the move needs 0 to 97/);
  assert.match(native.verify(ACCEPTANCE, unrealResult(unrealSamples(), { cut: [[0, 97, "OtherCam"]] })).problems.join("\n"), /no camera cut section holds this camera/);
  assert.match(native.verify(ACCEPTANCE, unrealResult(unrealSamples(), { player: { resolved: 0, samples: [] } })).problems.join("\n"), /resolves to no actor.*default view/);
  const player = { resolved: 1, samples: [{ frame: 96, location: [-250, 0, 160], rotation: { roll: 0, pitch: -2, yaw: -8 }, focal: 50, focus: 250, aperture: F32_2_8 }] };
  assert.equal(native.verify(ACCEPTANCE, unrealResult(unrealSamples(), { player })).ok, true, "the second probe's player read at frame 96");
  player.samples[0].location = [0, 0, 0];
  assert.equal(native.verify(ACCEPTANCE, unrealResult(unrealSamples(), { player })).ok, false, "a camera at the origin is the default view");
});

test("fromBlenderMatrix turns a Blender world matrix back: the probe's axes at t = 0 and its five samples are the move's", () => {
  const { right, up, forward } = BLENDER_T0;
  const cols = [right, up, forward.map((c) => -c), [0, -6, F32_1_6]];
  const t0 = native.fromBlenderMatrix([0, 1, 2].map((r) => cols.map((c) => c[r])), { lens: 35, focus: 6, fstop: F32_2_8 });
  close(t0.pitch, -2, 1e-5, "pitch from the stored 88 degrees"); close(t0.yaw, 0, 1e-9, "yaw"); close(t0.roll, 0, 1e-9, "roll");
  assert.deepEqual([t0.x, t0.y, t0.z, t0.focal, t0.focus, t0.aperture], [0, -6, F32_1_6, 35, 6, F32_2_8]);
  for (const [yaw, pitch, roll] of [[0, 0, 0], [8, -2, 0], [30, 0, 12], [0, 20, 15], [40, 25, 15], [-170, -60, -35], [200, 80, 5]]) {
    const back = native.fromBlenderMatrix(native.toBlenderMatrix({ x: 1, y: 2, z: 3, yaw, pitch, roll }));
    close(((back.yaw - yaw) % 360 + 540) % 360 - 180, 0, 1e-9, `yaw of ${yaw}, ${pitch}, ${roll}`);
    close(back.pitch, pitch, 1e-9, "pitch"); close(back.roll, roll, 1e-9, "roll");
    assert.deepEqual([back.x, back.y, back.z], [1, 2, 3]);
  }
  const first = blenderSamples()[0];
  first.matrix = [0, 1, 2].map((r) => cols.map((c) => c[r])).concat([[0, 0, 0, 1]]);
  const v = native.verify(ACCEPTANCE, blenderResult([first, ...blenderSamples().slice(1)]));
  assert.deepEqual([v.ok, v.checked, v.problems], [true, 5, []]);
  assert.ok(v.worst.pitch.error < 4.4e-6 && v.worst.focal.error < 8.7e-5 && v.worst.z.error < 2.4e-8, "the errors are the ones the probe measured");
});

test("verify fails Blender's read-back when y is 1 mm off, takes a wrapped yaw from a matrix, and compares by axes near straight up", () => {
  const off = blenderSamples(); off[1].matrix[1][3] += 1e-3;
  const v = native.verify(ACCEPTANCE, blenderResult(off));
  assert.equal(v.ok, false);
  assert.match(v.problems.join("\n"), /^y is off by 1\.00e-3 m at 1 s \(frame 25\)/m);
  const turn = withChannels({ yaw: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 540 }] }, roll: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 20 }] } });
  const frames = [1, 25, 49, 73, 97].map((frame) => { const s = sample(turn, (frame - 1) / 24); return { frame, matrix: native.toBlenderMatrix(s), lens: s.focal, focus: s.focus, fstop: s.aperture }; });
  assert.equal(native.verify(turn, blenderResult(frames)).ok, true, "a matrix cannot count turns, so 540 and 180 are the same view");
  const up = withChannels({ pitch: 89.9, yaw: 30 });
  const steep = [1, 97].map((frame) => { const s = sample(up, (frame - 1) / 24); return { frame, matrix: native.toBlenderMatrix(s), lens: s.focal, focus: s.focus, fstop: s.aperture }; });
  const vs = native.verify(up, blenderResult(steep));
  assert.equal(vs.ok, true);
  assert.ok("view" in vs.worst && "up" in vs.worst && !("yaw" in vs.worst), "looking nearly straight up, yaw and roll are not separable, so the axes are compared");
  assert.equal(native.verify(ACCEPTANCE, { ...blenderResult(), ok: false, error: "RuntimeError: no camera" }).ok, false);
  assert.match(native.verify(ACCEPTANCE, blenderResult([])).problems.join("\n"), /no read-back samples/);
});

test("a tolerance is the larger of its absolute value and a few steps of single precision at the channel's size", () => {
  assert.equal(native.toleranceFor("x", 6), 1e-5, "at the acceptance move's size the absolute tolerance governs");
  assert.equal(native.toleranceFor("focal", 50), 1e-3);
  close(native.toleranceFor("x", 5000), 8 * 2 ** -23 * 5000, 1e-12, "at 5 km it is eight steps of a 32-bit float");
  assert.ok(native.toleranceFor("focus", 2000) > 1e-3 && native.toleranceFor("focus", 2000) < 2.1e-3);
  // a correct apply far from the origin: every value came back as the nearest 32-bit float, in each tool's own units
  const far = withChannels({ y: { keys: [{ t: 0, v: 5000, out: { bezier: [0.42, 0, 0.58, 1] } }, { t: 4, v: 5003.5 }] }, x: -3200.123, focus: { keys: [{ t: 0, v: 2000, out: "ease-in-out" }, { t: 4, v: 1996.5 }] } });
  const f = Math.fround;
  const blender = [1, 25, 49, 73, 97].map((frame) => { const s = sample(far, (frame - 1) / 24);
    return { frame, matrix: native.toBlenderMatrix(s).map((row) => row.map(f)), lens: f(s.focal), focus: f(s.focus), fstop: f(s.aperture) }; });
  const vb = native.verify(far, blenderResult(blender));
  assert.equal(vb.ok, true, vb.problems.join("\n"));
  assert.ok(vb.worst.y.error > native.TOLERANCE.position, `the rounding alone (${vb.worst.y.error}) is past the absolute tolerance, so that tolerance would fail a correct apply`);
  assert.ok(vb.worst.y.tolerance > vb.worst.y.error && vb.worst.y.tolerance < 5e-3);
  const unreal = [0, 24, 48, 72, 96].map((frame) => { const s = sample(far, frame / 24);
    return { frame, values: { "Location.X": 100 * s.y, "Location.Y": 100 * s.x, "Location.Z": 100 * s.z, "Rotation.X": -s.roll, "Rotation.Y": s.pitch, "Rotation.Z": -s.yaw,
      CurrentFocalLength: f(s.focal), ManualFocusDistance: f(100 * s.focus), CurrentAperture: f(s.aperture) } }; });
  const vu = native.verify(far, unrealResult(unreal));
  assert.equal(vu.ok, true, vu.problems.join("\n"));
  assert.ok(vu.worst.focus.error > native.TOLERANCE.focus, "a 32-bit focus distance of 2 km is past the absolute tolerance too");
  // and a real error still fails: 2 cm at 5 km is four times the tolerance there
  blender[2].matrix[1][3] += 0.02;
  const wrong = native.verify(far, blenderResult(blender));
  assert.equal(wrong.ok, false);
  assert.match(wrong.problems.join("\n"), /^y is off by 2\.0\de-2 m at 2 s \(frame 49\).*the tolerance is 0\.0047\d* m/m);
});

test("a key that ends a bezier and starts a linear or held segment is warned about, and verify needs a sample inside both segments beside it", () => {
  const mixed = withChannels({ focal: { keys: [{ t: 0, v: 35, out: { bezier: [0.42, 0, 0.58, 1] } }, { t: 2, v: 50, out: "linear" }, { t: 4, v: 35 }] } });
  const u = native.toUnreal(mixed);
  const key = u.floats[0].keys[1];
  assert.deepEqual([key.interp, key.weightMode, key.arrive.weight > 0, key.leave.weight], ["linear", "arrive", true, 0], "the key keeps its arrive side and starts a linear segment");
  assert.match(u.warnings.join("\n"), /CurrentFocalLength: the key at 2 s ends a bezier and starts a linear segment, which was not measured in Unreal/);
  assert.deepEqual(native.toUnreal(ACCEPTANCE).warnings, [], "a linear segment before a bezier is the measured order and is not warned about");
  assert.deepEqual(native.mixedKeys(mixed), [{ channel: "focal", t: 2, before: [0, 2], after: [2, 4], next: "linear" }]);
  assert.deepEqual(native.mixedKeys(ACCEPTANCE), []);
  const at = (frame, nudge = 0) => { const s = sample(mixed, frame / 24); return { frame, values: { "Location.X": 100 * s.y, "Location.Y": 100 * s.x, "Location.Z": 100 * s.z, "Rotation.X": -s.roll, "Rotation.Y": s.pitch, "Rotation.Z": -s.yaw,
    CurrentFocalLength: s.focal + nudge, ManualFocusDistance: 100 * s.focus, CurrentAperture: s.aperture } }; };
  assert.equal(native.verify(mixed, unrealResult([0, 24, 48, 72, 96].map((n) => at(n)))).ok, true);
  const onKeysOnly = native.verify(mixed, unrealResult([0, 48, 96].map((n) => at(n))));
  assert.equal(onKeysOnly.ok, false, "every sample sits on a key, where a wrong curve reads right");
  assert.match(onKeysOnly.problems.join("\n"), /focal: the key at 2 s ends a bezier and starts a linear segment, and no read-back sample lies inside the segment from 0 to 2 s or the one from 2 to 4 s/);
  assert.match(native.verify(mixed, unrealResult([0, 24, 48, 96].map((n) => at(n)))).problems.join("\n"), /no read-back sample lies inside the segment from 2 to 4 s/);
  // a curve that came out linear where the bezier should be is caught by the sample inside it
  const flat = [0, 12, 48, 72, 96].map((n) => at(n, n === 12 ? 38.75 - sample(mixed, 0.5).focal : 0));
  assert.match(native.verify(mixed, unrealResult(flat)).problems.join("\n"), /^focal is off by/m);
});

// ---- jobs and argument lists -----------------------------------------------------------------

const SPACED = { job: "/tmp/my project/runs/apply job.json", result: "/tmp/my project/runs/apply result.json" };

test("a job carries the move's hash, the native values, and every frame to read back", () => {
  const job = native.buildJob({ tool: "unreal", actions: ["apply", "readback"], move: { id: "acceptance", sha256: contentHash(ACCEPTANCE) }, native: native.toUnreal(ACCEPTANCE),
    target: { sequence: "/Game/Shots/S010", camera: "ShotCam", binding: "spawnable", map: "/Game/Maps/Stage" } });
  assert.deepEqual(Object.keys(job), ["schema", "tool", "action", "target", "move", "native", "readback", "render"]);
  assert.deepEqual([job.schema, job.tool, job.action, job.readback.frames.length, job.readback.frames[0], job.readback.frames.at(-1)], [1, "unreal", ["apply", "readback"], 97, 0, 96]);
  const blend = native.buildJob({ tool: "blender", actions: ["apply", "readback"], move: { id: "a", sha256: "x" }, native: native.toBlender(ACCEPTANCE), target: { scene: "S010", camera: "S010Cam", file: "/tmp/a.blend" } });
  assert.deepEqual([blend.readback.frames[0], blend.readback.frames.at(-1)], [1, 97]);
  const base = { tool: "unreal", actions: ["apply"], move: { id: "a", sha256: "x" }, native: native.toUnreal(ACCEPTANCE) };
  assert.throws(() => native.buildJob({ ...base, target: { sequence: "/Game/Shots/S010 -ExecCmds=quit", camera: "ShotCam", binding: "spawnable", map: "/Game/Maps/Stage" } }), /--sequence must be a content path/);
  assert.throws(() => native.buildJob({ ...base, target: { sequence: "/Game/Shots/S010", camera: "ShotCam", binding: "rented", map: "/Game/Maps/Stage" } }), /--binding must be spawnable or possessable/);
  assert.throws(() => native.buildJob({ ...base, tool: "blender", target: { scene: "S 10", camera: "Cam" } }), /the scene's name/);
  assert.throws(() => native.buildJob({ ...base, actions: ["bake"], target: { sequence: "/Game/A/B", camera: "C", binding: "spawnable", map: "/Game/A/M" } }), /action must list/);
});

test("Blender's arguments: the exit-code flag and the .blend before --python, the job and result after --, and no JSON on the line", () => {
  const argv = native.blenderArgv({ blend: "/tmp/my project/shots.blend", script: "/plugin dir/camera_blender.py", ...SPACED });
  assert.deepEqual(argv, ["--background", "--factory-startup", "/tmp/my project/shots.blend", "--python-exit-code", "1", "--python", "/plugin dir/camera_blender.py",
    "--", "--job", SPACED.job, "--result", SPACED.result]);
  const at = (word) => argv.indexOf(word);
  assert.ok(at("--python-exit-code") < at("--python") && at("/tmp/my project/shots.blend") < at("--python") && at("--") > at("--python"));
  assert.equal(argv.some((a) => a.includes("{")), false, "the job travels as a file, never as JSON on the command line");
  assert.deepEqual(native.blenderArgv({ script: "s.py", job: "j", result: "r" }).slice(0, 4), ["--background", "--factory-startup", "--python-exit-code", "1"], "a .blend that does not exist yet is left out");
});

test("Unreal's script arguments: one element holds the script and its percent-encoded paths, and no content path or JSON is on the line", () => {
  const argv = native.unrealScriptArgv({ uproject: "D:\\My Games\\Film.uproject", script: "D:\\plugin dir\\dcc\\camera_unreal.py", ...SPACED });
  assert.deepEqual(argv, ["D:\\My Games\\Film.uproject", "-run=pythonscript",
    "-script=D:/plugin dir/dcc/camera_unreal.py --job /tmp/my%20project/runs/apply%20job.json --result /tmp/my%20project/runs/apply%20result.json",
    "-unattended", "-nosplash", "-nullrdr", "-stdout", "-FullStdOutLogOutput"]);
  const words = argv[2].slice("-script=D:/plugin dir/dcc/camera_unreal.py ".length).split(" ");
  assert.deepEqual(words, ["--job", "/tmp/my%20project/runs/apply%20job.json", "--result", "/tmp/my%20project/runs/apply%20result.json"], "split on spaces as the engine does, each argument arrives whole");
  assert.equal(argv.some((a) => a.includes("/Game/") || a.includes("{")), false);
  assert.equal(native.percentEncode("E:\\Shots & Co\\job 100%.json"), "E:/Shots%20%26%20Co/job%20100%25.json");
  assert.equal(decodeURIComponent(native.percentEncode("/tmp/caf\u00e9 \"quoted\"/j.json")), "/tmp/caf\u00e9 \"quoted\"/j.json", "it decodes back to the path");
});

test("Unreal's render arguments are the line the probe ran, and the sequence and preset are never arguments of their own", () => {
  const argv = native.unrealRenderArgv({ uproject: "/p/Film.uproject", map: "/Game/Maps/Stage", sequence: "/Game/Shots/S010", preset: "/Game/Shots/PLR_s010_candidate_preview", size: [640, 360] });
  assert.deepEqual(argv, ["/p/Film.uproject", "/Game/Maps/Stage", "-game", "-LevelSequence=/Game/Shots/S010", "-MoviePipelineConfig=/Game/Shots/PLR_s010_candidate_preview",
    "-windowed", "-ResX=640", "-ResY=360", "-RenderOffscreen", "-Unattended", "-NoSplash", "-nosound", "-stdout", "-FullStdOutLogOutput"]);
  assert.deepEqual(argv.filter((a) => a.startsWith("/Game/")), ["/Game/Maps/Stage"], "only the map, which the engine takes by position");
  assert.throws(() => native.unrealRenderArgv({ uproject: "p", map: "/Game/Maps/Stage", sequence: "/Game/S -run=x", preset: "/Game/A/B", size: [1, 1] }), /the sequence must be a content path/);
});

test("what an agent passes to a tool that runs an editor Python file: the script and the two paths as one JSON object", () => {
  const call = native.mcpCall({ script: "D:\\plugin\\camera_unreal.py", job: "D:\\runs\\apply.job.json", result: "D:\\runs\\apply.result.json" });
  assert.deepEqual(call, { file_path: "D:/plugin/camera_unreal.py", args: { job: "D:/runs/apply.job.json", result: "D:/runs/apply.result.json" },
    args_json: '{"job":"D:/runs/apply.job.json","result":"D:/runs/apply.result.json"}' });
});

test("the marker line is found under an engine's log prefix, and a line cut short is not a result", () => {
  const out = `LogInit: Display: starting\nLogPython: ${native.MARKER} {"schema":1,"ok":true,"tool":"unreal"}\nLogExit: done\n`;
  assert.deepEqual(native.parseMarker(out), { schema: 1, ok: true, tool: "unreal" });
  assert.equal(native.parseMarker(`${native.MARKER} {"schema":1,"ok":tr`), null);
  assert.equal(native.parseMarker("Blender quit\n"), null);
});

test("render settings are pinned per tool and quality, and say how closely two runs repeat", () => {
  assert.deepEqual(native.renderSettings("blender", "preview"), { engine: "BLENDER_WORKBENCH", video: true, motionBlur: false, shutter: 0.5, container: "MPEG4", codec: "H264", crf: "MEDIUM", preset: "GOOD", repeats: "bit for bit" });
  const dof = native.renderSettings("blender", "preview", { dof: true });
  assert.deepEqual([dof.engine, dof.samples, dof.video], ["BLENDER_EEVEE", 1, true], "Workbench draws no depth of field, so the preview moves to EEVEE at one sample");
  assert.deepEqual([native.renderSettings("blender", "preview", { motionBlur: true }).engine, native.renderSettings("blender", "final").video], ["BLENDER_EEVEE", false]);
  const gpu = native.renderSettings("blender", "final", { engine: "cycles", device: "gpu" });
  assert.deepEqual([gpu.device, gpu.gpuType, gpu.seed, gpu.animatedSeed, gpu.repeats], ["GPU", "OPTIX", 0, false, "within 2 levels of 255"]);
  // the GPU type is chosen by platform: OptiX where the probe measured it, Metal on macOS, whose build has no OptiX
  assert.deepEqual(["win32", "linux", "darwin"].map((platform) => native.renderSettings("blender", "final", { engine: "cycles", device: "gpu", platform }).gpuType), ["OPTIX", "OPTIX", "METAL"]);
  assert.equal("gpuType" in native.renderSettings("blender", "final", { engine: "cycles", platform: "darwin" }), false, "a CPU render names no GPU type");
  assert.deepEqual([native.renderSettings("blender", "final", { engine: "cycles", device: "gpu", deterministic: true }).device], ["CPU"], "--deterministic takes Cycles to the CPU");
  assert.deepEqual(native.renderSettings("unreal", "preview").consoleVariables, {});
  assert.deepEqual(native.renderSettings("unreal", "final", { deterministic: true }).consoleVariables, { "r.Lumen.DiffuseIndirect.Allow": 0, "r.Lumen.Reflections.Allow": 0 });
  assert.deepEqual([native.renderSettings("unreal", "preview").output, native.renderSettings("unreal", "final").output, native.renderSettings("unreal", "final", { mode: "queue" }).mode], ["mp4", "png", "queue"]);
  assert.throws(() => native.renderSettings("blender", "draft"), /--quality must be preview or final/);
});

// ---- a run is judged by its result file ------------------------------------------------------

const OK = (tool, extra = {}) => JSON.stringify({ schema: 1, ok: true, tool, version: "x", warnings: [], error: null, ...extra });

test("no result file is a failure whatever the exit code, and an ok result file is a pass whatever the exit code", () => {
  const none = native.judgeRun({ tool: "blender", status: 0, resultText: null });
  assert.equal(none.ok, false);
  assert.match(none.problems[0], /blender wrote no result file \(exit 0\)/);
  assert.equal(native.judgeRun({ tool: "unreal", status: 1, resultText: OK("unreal") }).ok, true, "the commandlet returned 1 on success in the probe");
  assert.equal(native.judgeRun({ tool: "unreal", status: -1, resultText: OK("unreal") }).ok, true);
  const failed = native.judgeRun({ tool: "unreal", status: 0, resultText: JSON.stringify({ schema: 1, ok: false, tool: "unreal", error: "RuntimeError: the sequence /Game/A/B is already in the project" }) });
  assert.equal(failed.ok, false);
  assert.match(failed.problems[0], /unreal reported a failure: RuntimeError: the sequence/);
  assert.match(native.judgeRun({ tool: "blender", status: 0, resultText: "{ not json" }).problems[0], /result file is not JSON/);
  assert.match(native.judgeRun({ tool: "blender", status: 0, resultText: OK("unreal") }).problems[0], /the result is from "unreal", not blender/);
  assert.match(native.judgeRun({ tool: "blender", status: 0, resultText: OK("blender", { move: { id: "a", sha256: "old" } }), expect: { id: "a", sha256: "new" } }).problems[0], /made from a different move/);
  assert.match(native.judgeRun({ tool: "blender", status: 1, resultText: OK("blender") }).warnings[0], /Blender exited 1 after writing a result that says ok/);
});

test("runJob removes an earlier result, starts the tool from an argument array, and reads only the file the run wrote", () => {
  const dir = tempDir("cam-run-");
  const resultFile = write(dir, "r.json", OK("unreal"));
  const calls = [];
  const silent = (exe, args, opts) => { calls.push({ exe, args, opts }); return { status: 0, stdout: "LogInit: nothing happened\n", stderr: "" }; };
  const missing = dcc.runJob({ tool: "unreal", exe: "/x/UnrealEditor-Cmd", args: ["a b", "c"], resultFile, spawn: silent });
  assert.equal(missing.ok, false, "the result left by an earlier run is not this run's");
  assert.match(missing.problems[0], /wrote no result file \(exit 0\)/);
  assert.match(missing.log, /nothing happened/);
  assert.deepEqual([calls[0].exe, calls[0].args, calls[0].opts.shell], ["/x/UnrealEditor-Cmd", ["a b", "c"], undefined], "no shell: a path with a space is one argument");
  const writes = (status) => () => { fs.writeFileSync(resultFile, OK("unreal")); return { status, stdout: "", stderr: "" }; };
  assert.deepEqual([dcc.runJob({ tool: "unreal", exe: "x", args: [], resultFile, spawn: writes(1) }).ok, dcc.runJob({ tool: "unreal", exe: "x", args: [], resultFile, spawn: writes(1) }).status], [true, 1]);
  const dead = dcc.runJob({ tool: "blender", exe: "/no/blender", args: [], resultFile, spawn: () => ({ status: null, error: new Error("spawn ENOENT") }) });
  assert.equal(dead.ok, false);
  assert.match(dead.problems[0], /blender could not be started: spawn ENOENT/);
});

test("the command-line render is the one place an exit code is read: 0 rendered, 3 no such sequence", () => {
  const args = { exe: "/x/UnrealEditor-Cmd", uproject: "/p/F.uproject", map: "/Game/M/Stage", sequence: "/Game/S/S010", preset: "/Game/S/P", size: [640, 360] };
  const seen = [];
  assert.equal(dcc.renderUnreal({ ...args, spawn: (exe, argv) => { seen.push(argv); return { status: 0, stdout: "", stderr: "" }; } }).ok, true);
  assert.deepEqual(seen[0], native.unrealRenderArgv(args));
  assert.match(dcc.renderUnreal({ ...args, spawn: () => ({ status: 3, stdout: "", stderr: "" }) }).problems[0], /exited 3: the sequence \/Game\/S\/S010 does not exist/);
  assert.equal(dcc.renderUnreal({ ...args, spawn: () => ({ status: 1, stdout: "LogX: failed\n", stderr: "" }) }).ok, false);
});

// ---- finding the tools -----------------------------------------------------------------------

const NOTHING = { env: { PATH: "" }, platform: "linux" };

test("doctor with nothing installed names each missing tool, the variable to set, and what it blocks, and still exits 0", async () => {
  const tools = dcc.doctor(NOTHING);
  assert.deepEqual(tools.map((t) => [t.id, t.found, t.env]), [["blender", false, "PL_BLENDER"], ["unreal", false, "PL_UNREAL"], ["ffmpeg", false, "PL_FFMPEG"]]);
  assert.match(tools[0].sentence, /^Blender was not found, so no Blender shot can be applied, checked or rendered\. .*PL_BLENDER.*need no Blender\.$/);
  assert.match(tools[1].sentence, /^The Unreal command-line editor \(UnrealEditor-Cmd\) was not found, .*PL_UNREAL.*--print-job/);
  assert.match(tools[2].sentence, /^ffmpeg was not found, .*PL_FFMPEG.*A folder of PNG frames needs no ffmpeg\.$/);
  const { code, out } = await captured(() => camera.run(["doctor"], NOTHING));
  assert.equal(code, 0);
  assert.match(out, /blender: missing\n {2}Blender was not found/);
  assert.match(out, /unreal: missing\n {2}The Unreal command-line editor/);
  assert.match(out, /stock keyframing tool takes an interpolation name and no tangents/);
  const json = await captured(() => camera.run(["doctor", "--json"], NOTHING));
  assert.deepEqual(JSON.parse(json.out).tools.map((t) => t.found), [false, false, false]);
});

test("a tool is found through its variable or on PATH, its version is read cheaply, and an old Blender is refused", () => {
  const dir = tempDir("cam-tools-");
  const blender = write(dir, "bin/blender", "");
  const engine = write(dir, "UE/Engine/Binaries/Linux/UnrealEditor-Cmd", "");
  write(dir, "UE/Engine/Build/Build.version", JSON.stringify({ MajorVersion: 5, MinorVersion: 8, PatchVersion: 3 }));
  assert.equal(dcc.toolPath("blender", { env: { PATH: path.dirname(blender) }, platform: "linux" }), blender);
  assert.equal(dcc.toolPath("blender", { env: { PATH: "", PL_BLENDER: blender }, platform: "linux" }), blender);
  assert.equal(dcc.toolPath("blender", { env: { PATH: path.dirname(blender), PL_BLENDER: path.join(dir, "gone") }, platform: "linux" }), null, "a variable that names no file is not papered over by PATH");
  assert.equal(dcc.toolPath("unreal", { env: { PATH: "", PL_UNREAL: engine }, platform: "linux" }), engine);
  assert.equal(dcc.unrealVersion(engine), "5.8.3");
  assert.equal(dcc.unrealVersion(blender), null);
  const says = (stdout) => () => ({ status: 0, stdout });
  assert.equal(dcc.blenderVersion(blender, { spawn: says("Blender 5.2.2 LTS\n\tbuild date: 2026-09-15\n") }), "5.2.2 LTS");
  assert.equal(dcc.blenderVersion(blender, { spawn: says("") }), null);
  assert.equal(dcc.versionNote("blender", "5.2.2 LTS"), null);
  assert.equal(dcc.versionNote("unreal", "5.8.3"), null);
  assert.equal(dcc.versionNote("blender", "4.5.1 LTS").level, "refuse");
  assert.deepEqual([dcc.versionNote("blender", "5.0.0").level, dcc.versionNote("unreal", "5.7.1").level], ["note", "note"]);
  assert.throws(() => dcc.needTool("blender", "applying a move", { env: { PATH: "", PL_BLENDER: path.join(dir, "gone") }, platform: "linux" }),
    (e) => e.code === 2 && /applying a move needs Blender\. PL_BLENDER names .*gone, and no file is there\./.test(e.message));
});

// ---- the command -----------------------------------------------------------------------------

/** Run a command function with stdout captured: { code, out }, or { error } when it threw. */
async function captured(fn) {
  const real = process.stdout.write;
  let out = "";
  process.stdout.write = (chunk) => { out += chunk; return true; };
  try { return { code: await fn(), out }; } catch (error) { return { error, out }; } finally { process.stdout.write = real; }
}

const moveFile = (dir, move = ACCEPTANCE) => write(dir, "move.json", JSON.stringify(move));
const UNREAL_FLAGS = ["--tool", "unreal", "--sequence", "/Game/Shots/S010", "--map", "/Game/Maps/Stage"];

test("the command module exports run and its subcommands, and says which it knows", async () => {
  assert.equal(typeof camera.run, "function");
  assert.deepEqual(Object.keys(camera.SUBCOMMANDS), ["list", "show", "save", "pin", "status", "doctor", "resolve", "sample", "apply", "verify", "render"]);
  const help = await captured(() => camera.run(["--help"]));
  assert.equal(help.code, 0);
  for (const name of Object.keys(camera.SUBCOMMANDS)) assert.match(help.out, new RegExp(`^ {2}${name}\\b`, "m"), name);
  assert.match(help.out, /PL_BLENDER.*PL_UNREAL/);
  assert.match((await captured(() => camera.run(["bake"]))).error.message, /unknown camera subcommand 'bake'/);
});

test("apply with a missing tool exits 2 with the sentence that names the variable, having written the job", async () => {
  const dir = tempDir("cam-apply-");
  const file = moveFile(dir);
  const blender = await captured(() => camera.run(["apply", file, "--tool", "blender", "--blend", path.join(dir, "a.blend"), "--job-dir", path.join(dir, "jobs")], NOTHING));
  assert.equal(blender.error?.code, 2);
  assert.match(blender.error.message, /applying a move needs Blender\. Blender was not found.*PL_BLENDER/);
  const unreal = await captured(() => camera.run(["apply", file, ...UNREAL_FLAGS, "--uproject", path.join(dir, "F.uproject"), "--job-dir", path.join(dir, "jobs")], NOTHING));
  assert.equal(unreal.error?.code, 2);
  assert.match(unreal.error.message, /needs the Unreal command-line editor\. .*PL_UNREAL/);
  const job = JSON.parse(read(path.join(dir, "jobs", "apply.job.json")));
  assert.deepEqual([job.tool, job.action, job.target.route, job.target.saveMap, job.move.sha256], ["unreal", ["apply", "readback"], "commandlet", true, contentHash(ACCEPTANCE)]);
  for (const [args, rx] of [
    [["apply", file], /--tool must be blender or unreal/], [["apply", file, "--tool", "blender"], /needs the \.blend/],
    [["apply", file, "--tool", "unreal", "--map", "/Game/M/S"], /needs --sequence/], [["apply", file, ...UNREAL_FLAGS], /needs the project \(--uproject/],
    [["apply", file, ...UNREAL_FLAGS, "--binding", "rented", "--print-job"], /--binding must be spawnable or possessable/],
    [["apply", path.join(dir, "none.json"), "--tool", "blender"], /cannot read the move/],
  ]) {
    const r = await captured(() => camera.run(args, NOTHING));
    assert.equal(r.error?.code, 2, args.join(" "));
    assert.match(r.error.message, rx);
  }
});

test("apply runs the tool, reads its result file, and verifies it: 0 when the read-back is the move, 1 when it is not, 2 when the run failed", async () => {
  const dir = tempDir("cam-apply-");
  const file = moveFile(dir), exe = write(dir, "bin/blender", "");
  const env = (answer) => ({ env: { PATH: "", PL_BLENDER: exe }, platform: "linux",
    spawn: (program, args) => { const r = args[args.indexOf("--result") + 1]; const text = answer(JSON.parse(read(args[args.indexOf("--job") + 1]))); if (text) fs.writeFileSync(r, text); return { status: 0, stdout: "", stderr: "" }; } });
  const perfect = (job, nudge = 0) => JSON.stringify({ ...blenderResult(job.readback.frames.map((frame) => {
    const s = sample(ACCEPTANCE, (frame - 1) / 24);
    return { frame, matrix: native.toBlenderMatrix({ ...s, y: s.y + (frame === 30 ? nudge : 0) }), lens: s.focal, focus: s.focus, fstop: s.aperture };
  })), move: job.move });
  const args = ["apply", file, "--tool", "blender", "--blend", path.join(dir, "shots.blend"), "--scene", "S010", "--camera", "S010Cam", "--job-dir", path.join(dir, "jobs")];
  const good = await captured(() => camera.run(args, env((job) => perfect(job))));
  assert.equal(good.code, 0, good.error?.message);
  assert.match(good.out, /applied 'acceptance' in blender 5\.2\.2 LTS/);
  assert.match(good.out, /checked 97 frames against the move\n[\s\S]*verified: every channel is within tolerance on every frame/);
  const job = JSON.parse(read(path.join(dir, "jobs", "apply.job.json")));
  assert.deepEqual([job.target, job.native.form, job.readback.frames.length], [{ scene: "S010", camera: "S010Cam", file: path.join(dir, "shots.blend"), replace: false }, "A", 97]);
  const bad = await captured(() => camera.run(args, env((j) => perfect(j, 1e-3))));
  assert.equal(bad.code, 1);
  assert.match(bad.out, /problem: y is off by 1\.00e-3 m .*\(frame 30\)[\s\S]*not verified/);
  const none = await captured(() => camera.run(args, env(() => null)));
  assert.equal(none.code, 2);
  assert.match(none.out, /applying 'acceptance' in blender failed:\n {2}blender wrote no result file \(exit 0\)/);
  const stale = await captured(() => camera.run(args, env((j) => JSON.stringify({ ...JSON.parse(perfect(j)), move: { id: "other", sha256: "0" } }))));
  assert.equal(stale.code, 2);
  assert.match(stale.out, /made from a different move/);
});

test("apply --print-job writes the job for an open editor and prints the call the agent makes; verify then reads the result", async () => {
  const dir = tempDir("cam-print-");
  const file = moveFile(dir), jobs = path.join(dir, "jobs");
  write(jobs, "apply.result.json", "{}");
  const printed = await captured(() => camera.run(["apply", file, ...UNREAL_FLAGS, "--binding", "possessable", "--print-job", "--job-dir", jobs, "--json"], NOTHING));
  assert.equal(printed.code, 0, printed.error?.message);
  const doc = JSON.parse(printed.out);
  assert.equal(doc.call.file_path, dcc.SCRIPTS.unreal.split(path.sep).join("/"));
  assert.deepEqual(JSON.parse(doc.call.args_json), { job: path.join(jobs, "apply.job.json").split(path.sep).join("/"), result: path.join(jobs, "apply.result.json").split(path.sep).join("/") });
  assert.equal(fs.existsSync(path.join(jobs, "apply.result.json")), false, "the result an earlier run left is removed, so the one found later is the new one");
  const job = JSON.parse(read(doc.job));
  assert.deepEqual([job.target.route, job.target.saveMap, job.target.binding], ["editor", false, "possessable"], "with the editor open the job leaves the level and its map alone");
  // the agent's call ran; the result file is what verify reads
  const result = { ...unrealResult(job.readback.frames.map((frame) => { const s = sample(ACCEPTANCE, frame / 24);
    return { frame, values: { "Location.X": 100 * s.y, "Location.Y": 100 * s.x, "Location.Z": 100 * s.z, "Rotation.X": -s.roll, "Rotation.Y": s.pitch, "Rotation.Z": -s.yaw,
      CurrentFocalLength: s.focal, ManualFocusDistance: 100 * s.focus, CurrentAperture: s.aperture } }; })), move: job.move };
  const ok = await captured(() => camera.run(["verify", write(dir, "ok.json", JSON.stringify(result)), "--move", file]));
  assert.equal(ok.code, 0, ok.out);
  result.readback.samples[40].values["Location.X"] += 0.1;
  const off = await captured(() => camera.run(["verify", write(dir, "off.json", JSON.stringify(result)), "--move", file]));
  assert.equal(off.code, 1);
  assert.match(off.out, /problem: y is off by 1\.00e-3 m/);
  const other = await captured(() => camera.run(["verify", write(dir, "other.json", JSON.stringify({ ...unrealResult(), move: { id: "elsewhere", sha256: "0" } })), "--move", file]));
  assert.equal(other.code, 1);
  assert.match(other.out, /made from another move \('elsewhere'\)/);
  assert.match((await captured(() => camera.run(["verify", path.join(dir, "ok.json")]))).error.message, /verify needs the move/);
});

test("with the editor open the default binding is the one measured there, and the printed job never offers the closed-editor line", async () => {
  const dir = tempDir("cam-open-");
  const file = moveFile(dir), jobs = path.join(dir, "jobs");
  const open = await captured(() => camera.run(["apply", file, ...UNREAL_FLAGS, "--print-job", "--job-dir", jobs], NOTHING));
  assert.equal(open.code, 0, open.error?.message);
  assert.equal(JSON.parse(read(path.join(jobs, "apply.job.json"))).target.binding, "possessable");
  assert.match(open.out, /binding: possessable, the default with the editor open: it is the binding the probes measured in an open editor/);
  assert.doesNotMatch(open.out, /with the editor closed|-run=pythonscript/, "this job is built for the open editor and would misbehave in a commandlet");
  assert.match(open.out, /creates assets in the person's open project.*ask them once before the first call/);
  const doc = JSON.parse((await captured(() => camera.run(["apply", file, ...UNREAL_FLAGS, "--print-job", "--job-dir", jobs, "--json"], NOTHING))).out);
  assert.deepEqual([doc.binding, "argv" in doc], ["possessable", false]);
  const asked = await captured(() => camera.run(["apply", file, ...UNREAL_FLAGS, "--binding", "spawnable", "--print-job", "--job-dir", jobs], NOTHING));
  assert.equal(JSON.parse(read(path.join(jobs, "apply.job.json"))).target.binding, "spawnable", "a binding asked for is the one used");
  assert.match(asked.out, /binding: spawnable, as asked: the sequence player it is built through was measured only with the editor closed/);
  // with the editor closed nothing changes: spawnable is the default
  const closed = await captured(() => camera.run(["apply", file, ...UNREAL_FLAGS, "--uproject", path.join(dir, "F.uproject"), "--job-dir", jobs], NOTHING));
  assert.equal(closed.error?.code, 2);
  assert.equal(JSON.parse(read(path.join(jobs, "apply.job.json"))).target.binding, "spawnable");
  // Blender's printed job still says how to run it by hand
  assert.match((await captured(() => camera.run(["apply", file, "--tool", "blender", "--blend", path.join(dir, "a.blend"), "--print-job", "--job-dir", jobs], NOTHING))).out, /run it as \(one argument per line, after the Blender executable\)/);
});

test("a Blender job carries replace only when asked, and render --collect is refused for Blender with the sentence that says what collect is for", async () => {
  const dir = tempDir("cam-replace-");
  write(dir, ".agents/perceptual/config.json", "{}");
  const file = moveFile(dir), jobs = path.join(dir, "jobs"), blend = path.join(dir, "a.blend");
  const job = () => JSON.parse(read(path.join(jobs, "apply.job.json")));
  await captured(() => camera.run(["apply", file, "--tool", "blender", "--blend", blend, "--print-job", "--job-dir", jobs], NOTHING));
  assert.equal(job().target.replace, false);
  await captured(() => camera.run(["apply", file, "--tool", "blender", "--blend", blend, "--replace", "--print-job", "--job-dir", jobs], NOTHING));
  assert.equal(job().target.replace, true);
  assert.match((await captured(() => camera.run(["--help"]))).out, /apply {4}MOVE\.json --tool blender --blend FILE [^\n]*\[--replace\]/);
  let spawned = 0;
  const env = { env: { PATH: "", PL_BLENDER: write(dir, "bin/blender", "") }, platform: "linux", spawn: () => { spawned++; return { status: 0, stdout: "", stderr: "" }; } };
  const collect = await captured(() => camera.run(["render", file, "--tool", "blender", "--blend", write(dir, "a.blend", ""), "--shot", "film__s010", "--collect", "--root", dir], env));
  assert.equal(collect.error?.code, 2);
  assert.match(collect.error.message, /--collect is for an Unreal render started elsewhere/);
  assert.equal(spawned, 0, "Blender was never started");
  // the GPU type travels in the job, chosen for the platform the command runs on
  const gpu = (platform) => camera.run(["render", file, "--tool", "blender", "--blend", blend, "--shot", "film__s010", "--quality", "final", "--engine", "cycles", "--device", "gpu", "--print-job", "--job-dir", jobs, "--root", dir], { ...NOTHING, platform });
  await captured(() => gpu("darwin"));
  assert.equal(JSON.parse(read(path.join(jobs, "render.job.json"))).render.settings.gpuType, "METAL");
  await captured(() => gpu("win32"));
  assert.equal(JSON.parse(read(path.join(jobs, "render.job.json"))).render.settings.gpuType, "OPTIX");
});

test("resolve says when the subject leaves the frame, stays quiet for a recipe that turns away on purpose, and notes a pin edited by hand", async () => {
  const dir = tempDir("cam-note-");
  await captured(() => camera.run(["pin", "push-in", "pan", "truck", "follow", "--root", dir]));
  const out = path.join(dir, "m.json");
  const resolve = (...args) => captured(() => camera.run(["resolve", ...args, "--root", dir, "--out", out]));
  const quiet = await resolve("push-in");
  assert.equal(quiet.code, 0, quiet.error?.message);
  assert.doesNotMatch(quiet.out, /note:/);
  // a truck far enough to slide the subject out of frame: one line, naming when
  const truck = await resolve("truck", "--params", "distance=6");
  assert.equal(truck.code, 0);
  assert.match(truck.out, /\nnote: the subject at \(0, 0, 1\.5\) is out of frame from \d(\.\d+)? s to 4 s of this 4 s move: sample it \(camera sample\) and change the parameters, or the recipe/);
  assert.equal(truck.out.split("\n").filter((l) => l.startsWith("note:")).length, 1);
  const json = JSON.parse((await resolve("truck", "--params", "distance=6", "--json")).out);
  assert.deepEqual([json.subject.leaves.length, json.subject.leaves[0].how, json.subject.onPurpose], [1, "out of frame", false]);
  // a recipe places its camera round the subject it is given, so the note names that subject
  assert.match((await resolve("truck", "--params", "distance=6", "--subject", "2,-2,1")).out, /note: the subject at \(2, -2, 1\) is out of frame from /);
  // a pan turns away from its subject on purpose: said plainly, not as something to fix
  const pan = await resolve("pan", "--params", "angle=90");
  assert.match(pan.out, /\nthe subject leaves the frame at \d(\.\d+)? s, which is what 'pan' is for/);
  assert.doesNotMatch(pan.out, /note:/);
  // a walking subject is checked along its walk
  assert.doesNotMatch((await resolve("follow")).out, /note:/);
  // a move file has no subject unless one is given
  assert.doesNotMatch((await captured(() => camera.run(["resolve", moveFile(dir), "--out", out]))).out, /subject/);
  assert.match((await captured(() => camera.run(["resolve", moveFile(dir), "--subject", "0,-20,1.6", "--out", out]))).out, /note: the subject at \(0, -20, 1\.6\) is behind the camera from 0 s to 4 s/);

  // a pin edited by hand is used, and said
  const pinFile = path.join(dir, ".agents/camera/recipes/push-in.json");
  const edited = JSON.parse(read(pinFile)); edited.params.distance.default = 2;
  fs.writeFileSync(pinFile, JSON.stringify(edited, null, 2));
  const local = await resolve("push-in");
  assert.equal(local.code, 0);
  assert.match(local.out, /note: the pin of 'push-in' was edited since it was pinned \(its hash is not the one pin\.json records\); it is used as it stands, since the repo's copy is the authority/);
  assert.equal(JSON.parse(read(out)).source.params.distance, 2, "the edited pin is the one resolved");
  assert.equal(JSON.parse((await resolve("push-in", "--json")).out).pin.local, true);
});

test("resolve turns a pinned recipe or a file into a move, sample reads it before any render, and the library commands answer", async () => {
  const dir = tempDir("cam-lib-");
  assert.match((await captured(() => camera.run(["resolve", "push-in", "--root", dir, "--out", path.join(dir, "m.json")]))).error.message, /'push-in' is not pinned in this repo/);
  const pinned = await captured(() => camera.run(["pin", "push-in", "--root", dir]));
  assert.equal(pinned.code, 0, pinned.error?.message);
  assert.match(pinned.out, /wrote +recipe 'push-in'/);
  assert.equal((await captured(() => camera.run(["status", "--root", dir]))).code, 0);
  const out = path.join(dir, "push.json");
  const resolved = await captured(() => camera.run(["resolve", "push-in", "--root", dir, "--params", "duration=2", "--fps", "24000/1001", "--out", out]));
  assert.equal(resolved.code, 0, resolved.error?.message);
  const move = JSON.parse(read(out));
  assert.deepEqual([move.kind, move.name, move.duration, move.fps], ["move", "push-in", 2, [24000, 1001]]);
  assert.equal(native.toBlender(move).fpsBase, 1.001);
  assert.equal(native.toUnreal(move).tool, "unreal", "a resolved recipe converts for both tools");
  const sampled = await captured(() => camera.run(["sample", out, "--t", "0", "--t", "2", "--subject", "0,0,1.5", "--json"]));
  assert.equal(sampled.code, 0, sampled.error?.message);
  const rows = JSON.parse(sampled.out).samples;
  assert.deepEqual(rows.map((r) => r.t), [0, 2]);
  assert.equal(rows[0].subject.inFrame, true);
  assert.ok(rows[1].subject.depth < rows[0].subject.depth, "a push-in ends nearer its subject");
  const again = await captured(() => camera.run(["resolve", moveFile(dir), "--out", path.join(dir, "again.json")]));
  assert.equal(again.code, 0, again.error?.message);
  assert.deepEqual(JSON.parse(read(path.join(dir, "again.json"))).channels, ACCEPTANCE.channels, "a move file with no rig resolves to itself");
  const list = await captured(() => camera.run(["list", "--json"]));
  assert.equal(JSON.parse(list.out).entries.filter((e) => e.origin === "catalog").length, 24);
  assert.match((await captured(() => camera.run(["show", "push-in"]))).out, /push-in: a recipe from the catalog/);
  assert.match((await captured(() => camera.run(["save", moveFile(dir)]))).error.message, /save needs the area's data directory/);
  assert.match((await captured(() => camera.run(["resolve", "push-in", "--root", dir, "--params", "speed=9", "--out", out]))).error.message, /unknown parameter 'speed'/);
});

test("render lands in the shot: a Blender preview as <source>.mp4, an Unreal final as frames/<source>/000000.png upward", async () => {
  const root = tempDir("cam-render-");
  write(root, ".agents/perceptual/config.json", "{}");
  const file = moveFile(root), blend = write(root, "shots.blend", ""), exe = write(root, "bin/blender", ""), engine = write(root, "bin/UnrealEditor-Cmd", "");
  const shot = path.join(root, ".agents/perceptual/shots/film__s010");
  const jobs = [];
  const blenderEnv = { env: { PATH: "", PL_BLENDER: exe }, platform: "linux", spawn: (program, args) => {
    const job = JSON.parse(read(args[args.indexOf("--job") + 1])); jobs.push(job);
    const made = path.join(job.render.out, `${job.render.name}.mp4`); fs.mkdirSync(job.render.out, { recursive: true }); fs.writeFileSync(made, "video");
    fs.writeFileSync(args[args.indexOf("--result") + 1], JSON.stringify({ schema: 1, ok: true, tool: "blender", version: "5.2.2 LTS", move: job.move, warnings: [], error: null, render: { files: [made], seconds: 4.3 } }));
    return { status: 0, stdout: "", stderr: "" };
  } };
  const preview = await captured(() => camera.run(["render", file, "--tool", "blender", "--blend", blend, "--shot", "film__s010", "--quality", "preview", "--root", root], blenderEnv));
  assert.equal(preview.code, 0, preview.error?.message ?? preview.out);
  assert.equal(read(path.join(shot, "candidate.mp4")), "video");
  assert.deepEqual([jobs[0].action, jobs[0].render.quality, jobs[0].render.out, jobs[0].render.name, jobs[0].render.size, jobs[0].render.settings.engine, jobs[0].render.settings.frames],
    [["render"], "preview", shot, "candidate", [640, 360], "BLENDER_WORKBENCH", [1, 97]]);
  assert.match(preview.out, /two runs of this job repeat bit for bit/);

  // Unreal: the script writes the preset, the command line renders into a staging folder, and the frames are renumbered into the shot
  const lines = [];
  const unrealEnv = { env: { PATH: "", PL_UNREAL: engine }, platform: "linux", spawn: (program, args) => {
    lines.push(args);
    if (args[1] === "-run=pythonscript") {
      const words = args[2].split(" ").map(decodeURIComponent);
      const job = JSON.parse(read(words[words.indexOf("--job") + 1])); jobs.push(job);
      fs.writeFileSync(words[words.indexOf("--result") + 1], JSON.stringify({ schema: 1, ok: true, tool: "unreal", version: "5.8.3", move: job.move, warnings: [], error: null, render: { mode: "preset", preset: job.render.settings.preset } }));
      return { status: 1, stdout: "", stderr: "" };
    }
    const staged = jobs.at(-1).render.out;
    for (const n of [0, 1, 2, 10]) fs.writeFileSync(path.join(staged, `plate.${String(n).padStart(4, "0")}.png`), `frame ${n}`);
    return { status: 0, stdout: "", stderr: "" };
  } };
  const final = ["render", file, ...UNREAL_FLAGS, "--uproject", path.join(root, "Film.uproject"), "--shot", "film__s010", "--source", "plate", "--quality", "final", "--deterministic", "--root", root];
  const done = await captured(() => camera.run(final, unrealEnv));
  assert.equal(done.code, 0, done.error?.message ?? done.out);
  const frames = path.join(shot, "frames", "plate");
  assert.deepEqual(fs.readdirSync(frames).sort(), ["000000.png", "000001.png", "000002.png", "000003.png"]);
  assert.equal(read(path.join(frames, "000003.png")), "frame 10", "frames are renumbered from 0 in frame order");
  const job = jobs.at(-1);
  assert.deepEqual([job.render.settings.mode, job.render.settings.preset, job.render.settings.consoleVariables, job.render.size],
    ["preset", "/Game/Shots/PLR_film_s010_plate_final", { "r.Lumen.DiffuseIndirect.Allow": 0, "r.Lumen.Reflections.Allow": 0 }, [1920, 1080]]);
  assert.deepEqual(lines[1].slice(1, 5), ["/Game/Maps/Stage", "-game", "-LevelSequence=/Game/Shots/S010", "-MoviePipelineConfig=/Game/Shots/PLR_film_s010_plate_final"]);
  assert.match(done.out, /warning: the move has 97 frames and 4 were written/);
  assert.match(done.out, /look at the first frame before trusting the rest/);

  // with the editor open: the job is printed, the agent starts the render, and --collect brings the files in
  const open = await captured(() => camera.run([...final.filter((a) => a !== "--deterministic"), "--print-job", "--json"], NOTHING));
  assert.equal(open.code, 0, open.error?.message);
  const doc = JSON.parse(open.out);
  assert.equal(JSON.parse(read(doc.job)).render.settings.mode, "queue");
  assert.equal(JSON.parse(read(JSON.parse(doc.status.args_json).job)).render.settings.mode, "status");
  const staged = JSON.parse(read(doc.job)).render.out;
  for (const n of [5, 6]) fs.writeFileSync(path.join(staged, `plate.${String(n).padStart(4, "0")}.png`), `later ${n}`);
  const collected = await captured(() => camera.run([...final.filter((a) => a !== "--deterministic"), "--collect"], NOTHING));
  assert.equal(collected.code, 0, collected.error?.message);
  assert.deepEqual(fs.readdirSync(frames).sort(), ["000000.png", "000001.png"], "the frames of the earlier render are gone");
  assert.equal(read(path.join(frames, "000000.png")), "later 5");
  assert.match((await captured(() => camera.run([...final, "--collect"], NOTHING))).error.message, /nothing to collect/);

  const failed = await captured(() => camera.run(final, { ...unrealEnv, spawn: (program, args) => (args[1] === "-run=pythonscript" ? unrealEnv.spawn(program, args) : { status: 3, stdout: "", stderr: "" }) }));
  assert.equal(failed.code, 2);
  assert.match(failed.out, /the render exited 3: the sequence \/Game\/Shots\/S010 does not exist/);
  for (const [args, rx] of [[["render", file, "--tool", "blender", "--blend", blend], /render needs the shot/], [["render", file, "--tool", "blender", "--blend", blend, "--shot", "s", "--quality", "draft"], /--quality must be preview or final/],
    [["render", file, "--tool", "blender", "--blend", blend, "--shot", "s", "--size", "big"], /--size wants WIDTHxHEIGHT/]]) {
    assert.match((await captured(() => camera.run([...args, "--root", root], blenderEnv))).error.message, rx);
  }
});

// ---- the two Python scripts ------------------------------------------------------------------

const PROBE_NAMES = /metahuman|motionlab|markerless|_CameraProbe|Probe_?Cam|\bnick\b|UE_5\.8|scripts2|AcceptCam/i;
const ABSOLUTE = /[A-Za-z]:[\\/]|\/(?:Users|home|Program Files|opt|mnt|Volumes)\//;

test("the Blender script, read as text: slotted actions, free handles, the evaluated read-back, the two renders, and nothing it must not call", () => {
  const text = read(PY.blender);
  for (const call of ["bpy.data.actions.new(", ".slots.new(id_type=", ".layers.new(\"Layer\").strips.new(type='KEYFRAME')", ".channelbag(slot, ensure=True)", ".fcurves.new(",
    "keyframe_points.add(", "handle_left_type = kp.handle_right_type = 'FREE'", "fc.update()", "animation_data.action_slot = slot", "evaluated_depsgraph_get()", ".evaluated_get(dg)",
    "scene.frame_set(whole, subframe=", "matrix_world", "ce.data.lens", "ce.data.dof.focus_distance", "media_type = 'VIDEO'", "bpy.ops.render.render(animation=True)",
    "bpy.ops.render.render(write_still=True)", '"%06d" % i', "bpy.ops.wm.save_mainfile()", "bpy.ops.wm.save_as_mainfile(filepath=", "tuple(bpy.app.version)", "raise SystemExit(1)", "def run(args):"]) {
    assert.ok(text.includes(call), `the Blender script calls ${call}`);
  }
  for (const banned of ["action.fcurves", "keyframe_insert(", "render.opengl", "constraints.new", "modifiers.new", "add_camera_rigs", "euler_filter"]) {
    assert.equal(text.includes(banned), false, `the Blender script must not hold ${banned}`);
  }
  assert.match(text, /^OLDEST = \(5, 0, 0\)$/m);
  assert.match(text, /^MEASURED = \(5, 2, 2\)$/m);
});

test("the Unreal script, read as text: the measured calls, the camera it never respawns, its own render queue, and no way to end the process", () => {
  const text = read(PY.unreal);
  for (const call of ["from urllib.parse import unquote", "unreal.EditorLoadingAndSavingUtils.load_map(", "unreal.AssetToolsHelpers.get_asset_tools().create_asset(", "unreal.LevelSequenceFactoryNew()",
    "spawn_actor_from_class(unreal.CineCameraActor", "seq.add_possessable(cam)", "seq.add_possessable(comp)", "seq.add_spawnable_from_class(unreal.CineCameraActor)",
    'get_object_template().get_editor_property("camera_component")', "unreal.LevelSequencePlayer.create_level_sequence_player(", "comp_b.set_parent(cam_b)", "unreal.MovieScene3DTransformTrack",
    'get_editor_property("channel_name")', "unreal.MovieSceneFloatTrack", "set_property_name_and_path(", "unreal.MovieSceneCameraCutTrack", "set_camera_binding_id(", "save_map(_world(job), target[\"map\"])",
    "unreal.EditorAssetLibrary.save_loaded_asset(seq)", "evaluate_keys(seq.make_range(", "unreal.RichCurveTangentMode.RCTM_BREAK", "set_leave_tangent_weight(", "set_arrive_tangent_weight(",
    "set_tangent_weight_mode(", "get_all_level_actors()", '"MovieSceneSpawnTrack" not in kinds', "unreal.new_object(unreal.MoviePipelineQueue, unreal.get_transient_package())",
    "render_queue_instance_with_executor(queue, unreal.MoviePipelinePIEExecutor)", "unreal.MoviePipelinePrimaryConfig", "asset.copy_from(cfg)", "add_or_update_console_variable(", "def run(args):"]) {
    assert.ok(text.includes(call), `the Unreal script calls ${call}`);
  }
  for (const banned of ["sys.exit", "SystemExit", "os._exit", "quit(", "delete_all_jobs", "get_queue()", "render_queue_with_executor(", "CameraRig_Rail", "CameraRig_Crane", "CameraShake", "bake_transform"]) {
    assert.equal(text.includes(banned), false, `the Unreal script must not hold ${banned}`);
  }
  // the rename comes after every track and key, as the probe did it, and the world is asked for only where a step needs one
  assert.ok(text.indexOf("cam_b.set_display_name(target[\"camera\"])") > text.indexOf("cut.set_camera_binding_id("), "the binding is named after it is keyed");
  assert.equal(text.split("get_editor_world()").length - 1, 1, "one place asks for the editor world");
  for (const named of ["SystemLibrary.get_engine_version", "get_playback_start, get_playback_end", "get_arrive_tangent_weight could not be read"]) assert.ok(text.includes(named), `a failed ${named} is reported by name`);
  assert.equal(/except Exception:\s*\n\s*return "unknown"/.test(text), false, "no unmeasured read fails silently");
  const destroyed = text.match(/destroy_actor\([^)]*\)/g) ?? [];
  assert.ok(destroyed.length >= 2 && destroyed.every((d) => d === "destroy_actor(player_actor)"), "the only actor ever destroyed is a sequence player's own; a camera in the level is reused, never respawned");
});

test("both scripts share one contract: the marker line, the two flags, the schema and the measured builds, with no machine path or probe name", () => {
  for (const [tool, file] of Object.entries(PY)) {
    const text = read(file);
    assert.match(text, new RegExp(`^MARKER = "${native.MARKER}"$`, "m"), tool);
    assert.match(text, new RegExp(`^SCHEMA = ${native.JOB_SCHEMA}$`, "m"), tool);
    assert.match(text, new RegExp(`^MEASURED_ON = "${native.MEASURED_ON[tool].replaceAll(".", "\\.")}"$`, "m"), tool);
    assert.ok(text.includes('print(MARKER + " " + line)') && text.split("print(").length === 2, `${tool}: exactly one line is printed, the marker and the result`);
    assert.ok(text.includes("--job <job.json> --result <result.json>") && text.includes('args["job"]') && text.includes('args.get("result")'), `${tool}: --job and --result`);
    assert.match(text, /The calls\s+this script makes were measured on (?:Blender|Unreal Engine) [\d.]+/, `${tool}: the calls were measured, one by one`);
    assert.match(text, /this script itself has not yet run in (?:Blender|the editor), so its first apply is a test/, `${tool}: and the script has not run`);
    assert.doesNotMatch(text, /the script was measured on|^Measured on|\. Measured on/m, `${tool}: nothing says the script itself was measured`);
    for (const field of ["schema", "ok", "tool", "version", "measuredOn", "created", "readback", "render", "warnings", "error"]) assert.ok(text.includes(`"${field}"`), `${tool}: the result has ${field}`);
    assert.equal(ABSOLUTE.test(text), false, `${tool}: no absolute path`);
    assert.equal(PROBE_NAMES.test(text), false, `${tool}: no name from the probes' machine`);
    assert.equal(text.includes("\r"), false, `${tool}: LF line endings`);
    assert.equal(/[\u2013\u2014]/.test(text), false, `${tool}: no dash characters`);
  }
  for (const doc of ["dcc-blender.md", "dcc-unreal.md"]) {
    const text = read(path.join(DESIGN, "routes/video/references", doc));
    assert.equal(ABSOLUTE.test(text) || PROBE_NAMES.test(text), false, `${doc}: no machine path or probe name`);
    assert.equal(/[\u2013\u2014]|\r/.test(text), false, `${doc}: no dash characters, LF endings`);
    assert.match(text, /^## Measured on$/m, doc);
    assert.match(text, /^## What it cannot do$/m, doc);
  }
});

const python = ["python3", "python"].find((p) => spawnSync(p, ["--version"], { encoding: "utf8" }).status === 0) ?? null;
const noPython = python ? false : "python3 is not installed here: the two scripts were not compiled or run against stand-ins";

test("both scripts compile", { skip: noPython }, () => {
  const out = tempDir("cam-pyc-");
  for (const [tool, file] of Object.entries(PY)) {
    const r = spawnSync(python, ["-I", "-B", "-c", "import py_compile, sys; py_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True)", file, path.join(out, `${tool}.pyc`)], { encoding: "utf8" });
    assert.equal(r.status, 0, `${tool}: ${r.stderr}`);
  }
  assert.equal(fs.existsSync(path.join(path.dirname(PY.blender), "__pycache__")), false, "nothing is written beside the scripts");
});

// Stand-ins for the two tools' Python modules: enough of each object model for a whole job to run through the
// script, recording what it was told. They are strict: every object holds only the attribute and call names the
// probe reports show for it (each group in the harness says which part of which report), so a misspelt or invented
// name raises, is recorded as a violation, and fails the test, whether or not the script caught the error. They
// prove the scripts' own logic against the measured names (the right branch, the job's numbers passed through
// untouched), not that Blender or Unreal accepts the calls: the probes are the evidence for that, and neither
// script has yet run inside its tool.
const HARNESS = String.raw`
import importlib.util, json, os, sys, types

tool, script, job_file, result_file, extra = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], json.loads(sys.argv[5])
seen = {}
VIOLATIONS = []   # every name asked of a stand-in that no probe report shows, whether or not the script caught the error
UNMEASURED = []   # the calls the script makes that no probe ran, each time it reaches for one that is not served
SERVED = set(extra.get("served", []))


class Strict:
    """An object that holds only the names in ALLOWED, plus its class's own methods. Reading or setting any other
    name is recorded and raises AttributeError, so a misspelt or invented attribute cannot pass for a real one."""
    ALLOWED = frozenset()

    def __init__(self, **values):
        unknown = set(values) - set(type(self).ALLOWED)
        assert not unknown, "%s is built with names outside its own set: %s" % (type(self).__name__, sorted(unknown))
        object.__setattr__(self, "_values", dict(values))

    def __getattr__(self, name):
        values = object.__getattribute__(self, "_values")
        if name in values:
            return values[name]
        if name.startswith("__"):
            raise AttributeError(name)
        if name in GATED.get(type(self).__name__, ()):
            if name in SERVED:
                return object.__getattribute__(self, "_um_" + name)
            UNMEASURED.append(name)
            raise AttributeError("%s.%s was not run by any probe" % (type(self).__name__, name))
        if name not in type(self).ALLOWED:
            VIOLATIONS.append("%s.%s" % (type(self).__name__, name))
            raise AttributeError("%s has no '%s' in the probe reports" % (type(self).__name__, name))
        raise AttributeError("%s.%s was never set" % (type(self).__name__, name))

    def __setattr__(self, name, value):
        if name not in type(self).ALLOWED:
            VIOLATIONS.append("%s.%s =" % (type(self).__name__, name))
            raise AttributeError("%s has no '%s' to set in the probe reports" % (type(self).__name__, name))
        object.__getattribute__(self, "_values")[name] = value


GATED = {}


def strict(name, allowed, **methods):
    return type(name, (Strict,), {"ALLOWED": frozenset(allowed.split()), **methods})


def load():
    spec = importlib.util.spec_from_file_location("camera_script", script)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def touch(root, dotted):
    """Walk a dotted path on a stand-in, for the test that a name outside the sets is refused."""
    try:
        for part in dotted.split("."):
            root = getattr(root, part)
    except AttributeError:
        pass


if tool == "blender":
    # The names below are the ones the Blender probe report (camera-probe-blender.md, Blender 5.2.2 LTS) shows
    # being read, set or called. Each group says where in the report its names come from.
    #
    # Part 1 and scripts/01_env.py: bpy.app.version, version_string; preferences.addons["cycles"].preferences
    #   .compute_device_type, .get_devices(), .devices[].use/.type (also scripts/08_render.py)
    # 2.1 Scene setup: scene.render.fps, fps_base, resolution_x, resolution_y, resolution_percentage;
    #   scene.frame_start, frame_end, frame_set(f)
    # 2.2 Camera object and data: bpy.data.cameras.new, bpy.data.objects.new, scene.collection.objects.link,
    #   cd.type, lens_unit, lens, sensor_width, sensor_height, sensor_fit, dof.use_dof, dof.focus_distance,
    #   dof.aperture_fstop
    # 2.3 Keyframing: bpy.data.actions.new, act.slots.new(id_type=, name=), act.layers.new(name),
    #   layer.strips.new(type=), strip.channelbag(slot, ensure=True), strip.channelbags, bag.slot.identifier,
    #   bag.fcurves.new(path, index=, group_name=), fc.data_path, fc.array_index, fc.keyframe_points.add(n),
    #   fc.update(), animation_data_create(), animation_data.action, animation_data.action_slot
    # 2.4 Interpolation and handles: kp.co, interpolation, handle_left_type, handle_right_type, handle_left,
    #   handle_right
    # 2.5 and Part 3: rotation_mode, rotation_euler, location, delta_rotation_euler
    # 2.6 Constraints and rigs: ob.parent, matrix_parent_inverse (and mathutils.Matrix.Identity), matrix_world
    # 2.9 Camera switching: bpy.data.scenes.new, bpy.context.window.scene, scene.camera
    # 2.10 Evaluating: bpy.context.evaluated_depsgraph_get(), ob.evaluated_get(dg), frame_set(f, subframe=)
    # 2.12 Motion blur: scene.render.use_motion_blur, motion_blur_shutter, scene.eevee.motion_blur_steps
    # 5.1 Cheapest preview: render.engine, image_settings.media_type, render.ffmpeg.format, codec,
    #   constant_rate_factor, ffmpeg_preset, audio_codec, bpy.ops.render.render(animation=True)
    # 5.2 to 5.4 and scripts/08_render.py: image_settings.file_format, color_mode, color_depth, compression,
    #   use_file_extension, use_overwrite, use_placeholder, render.filepath, scene.cycles.samples,
    #   use_adaptive_sampling, use_denoising, seed, use_animated_seed, device, scene.eevee.taa_render_samples,
    #   bpy.ops.render.render(write_still=True)
    # scripts/03 and 04: bpy.data.scenes.get, objects.get, actions.get, actions.remove, animation_data_clear(),
    #   bpy.data.filepath, bpy.ops.wm.save_mainfile(), save_as_mainfile(filepath=), scene.objects.get
    calls = {"save": 0, "save_as": 0, "frames": [], "cleared": [], "removed": []}
    spec = extra.get("scene", {})

    Dof = strict("CameraDOFSettings", "use_dof focus_distance aperture_fstop")
    AnimData = strict("AnimData", "action action_slot")
    Slot = strict("ActionSlot", "identifier")
    Keyframe = strict("Keyframe", "co interpolation handle_left_type handle_right_type handle_left handle_right")

    class KeyframePoints(list):
        def add(self, n):
            self.extend(Keyframe() for _ in range(n))

    class FCurve(Strict):
        ALLOWED = frozenset("data_path array_index keyframe_points".split())
        def update(self):
            updated.add(id(self))
    updated, groups = set(), {}

    class FCurves(list):
        def new(self, data_path, index=0, group_name=None):
            fc = FCurve(data_path=data_path, array_index=index, keyframe_points=KeyframePoints())
            groups[id(fc)] = group_name
            self.append(fc)
            return fc

    Channelbag = strict("ActionChannelbag", "slot fcurves")

    class Strip(Strict):
        ALLOWED = frozenset(["channelbags"])
        def channelbag(self, slot, ensure=False):
            for bag in self.channelbags:
                if bag.slot is slot:
                    return bag
            if not ensure:
                return None
            bag = Channelbag(slot=slot, fcurves=FCurves())
            self.channelbags.append(bag)
            return bag

    class Strips(list):
        def new(self, type):
            assert type == 'KEYFRAME', type
            s = Strip(channelbags=[])
            self.append(s)
            return s

    Layer = strict("ActionLayer", "strips")

    class Layers(list):
        def new(self, name):
            layer = Layer(strips=Strips())
            self.append(layer)
            return layer

    class Slots(list):
        def new(self, id_type, name):
            s = Slot(identifier={"OBJECT": "OB", "CAMERA": "CA"}[id_type] + name)
            self.append((id_type, name, s))
            return s

    Action = strict("Action", "name slots layers")

    class DataBlock(Strict):
        def animation_data_clear(self):
            calls["cleared"].append(self.name)
            self.animation_data = None
        def animation_data_create(self):
            if self.animation_data is None:
                self.animation_data = AnimData(action=None, action_slot=None)
            return self.animation_data

    class CameraData(DataBlock):
        ALLOWED = frozenset("name type lens_unit lens sensor_fit sensor_width sensor_height dof animation_data".split())

    EvalData = strict("EvaluatedCamera", "lens dof")
    Evaluated = strict("EvaluatedObject", "matrix_world data")

    class Object(DataBlock):
        ALLOWED = frozenset("name type data parent matrix_parent_inverse rotation_mode location rotation_euler delta_rotation_euler animation_data".split())
        def evaluated_get(self, depsgraph):
            assert depsgraph == "depsgraph"
            return Evaluated(matrix_world=[[1.0, 0.0, 0.0, 0.0], [0.0, 0.0, -1.0, -6.0], [0.0, 1.0, 0.0, 1.6], [0.0, 0.0, 0.0, 1.0]],
                             data=EvalData(lens=35.0, dof=Dof(use_dof=True, focus_distance=6.0, aperture_fstop=2.8)))

    objects, scene_objects, actions, action_records = {}, {}, {}, []

    def new_camera_data(name):
        return CameraData(name=name, type='PERSP', lens_unit='MILLIMETERS', lens=50.0, sensor_fit='AUTO', sensor_width=36.0, sensor_height=24.0,
                          dof=Dof(use_dof=False, focus_distance=10.0, aperture_fstop=2.8), animation_data=None)

    def new_object(name, data):
        ob = Object(name=name, type=('EMPTY' if data is None else 'CAMERA'), data=data, parent=None, matrix_parent_inverse=None, rotation_mode='XYZ',
                    location=(0.0, 0.0, 0.0), rotation_euler=(0.0, 0.0, 0.0), delta_rotation_euler=(0.0, 0.0, 0.0), animation_data=None)
        objects[name] = ob
        return ob

    def new_action(name):
        act = Action(name=name, slots=Slots(), layers=Layers())
        actions[name] = act
        action_records.append(act)
        return act

    class Objects(Strict):
        def get(self, name):
            return objects.get(name)
        def new(self, name, data):
            return new_object(name, data)

    class Cameras(Strict):
        def new(self, name):
            return new_camera_data(name)

    class Actions(Strict):
        def get(self, name):
            return actions.get(name)
        def new(self, name):
            return new_action(name)
        def remove(self, action):
            calls["removed"].append(action.name)
            actions.pop(action.name, None)

    class CollectionObjects(Strict):
        def link(self, ob):
            scene_objects[ob.name] = ob

    class SceneObjects(Strict):
        def get(self, name):
            return scene_objects.get(name)

    Collection = strict("Collection", "objects")
    ImageSettings = strict("ImageFormatSettings", "media_type file_format color_mode color_depth compression")
    Ffmpeg = strict("FFmpegSettings", "format codec constant_rate_factor ffmpeg_preset audio_codec")
    Render = strict("RenderSettings", "fps fps_base engine use_motion_blur motion_blur_shutter resolution_x resolution_y resolution_percentage "
                    "image_settings use_file_extension use_overwrite use_placeholder ffmpeg filepath")
    Cycles = strict("CyclesRenderSettings", "samples use_adaptive_sampling use_denoising seed use_animated_seed device")
    Eevee = strict("SceneEEVEE", "taa_render_samples motion_blur_steps")

    class Scene(Strict):
        ALLOWED = frozenset("name render frame_start frame_end camera collection objects cycles eevee".split())
        def frame_set(self, frame, subframe=0.0):
            calls["frames"].append(frame + subframe)

    def new_scene(name, **over):
        render = Render(fps=over.get("fps", 24), fps_base=over.get("fps_base", 1.0), engine="BLENDER_WORKBENCH", use_motion_blur=False, motion_blur_shutter=0.5,
                        resolution_x=640, resolution_y=360, resolution_percentage=100, image_settings=ImageSettings(media_type='IMAGE', file_format='PNG', color_mode='RGB', color_depth='8', compression=15),
                        use_file_extension=True, use_overwrite=True, use_placeholder=False, ffmpeg=Ffmpeg(format='MPEG4', codec='H264', constant_rate_factor='MEDIUM', ffmpeg_preset='GOOD', audio_codec='NONE'), filepath="")
        return Scene(name=name, render=render, frame_start=over.get("frame_start", 1), frame_end=over.get("frame_end", 97), camera=None,
                     collection=Collection(objects=CollectionObjects()), objects=SceneObjects(),
                     cycles=Cycles(samples=4096, use_adaptive_sampling=True, use_denoising=True, seed=0, use_animated_seed=False, device='CPU'),
                     eevee=Eevee(taa_render_samples=64, motion_blur_steps=1))

    # a file that already holds the job's scene at the move's own rate and range, unless the test says otherwise
    scenes = {} if spec.get("missing") else {"S010": new_scene("S010", **spec)}
    made_scenes = []

    class Scenes(Strict):
        def get(self, name):
            return scenes.get(name)
        def new(self, name):
            scenes[name] = new_scene(name, fps=24, fps_base=1.0, frame_start=1, frame_end=250)
            made_scenes.append(name)
            return scenes[name]

    for name, kind in extra.get("existing", {}).items():
        ob = new_object(name, None if kind == "EMPTY" else new_camera_data(name + "Data"))
        ob.type = kind
        if "S010" in scenes:
            scene_objects[name] = ob
    for name in extra.get("keyed", []):       # an object that already plays an action
        objects[name].animation_data = AnimData(action=new_action(name + "Old"), action_slot=None)
    for child, parent in extra.get("parents", {}).items():
        objects[child].parent = objects[parent]
    if spec.get("camera") and "S010" in scenes:
        scenes["S010"].camera = objects[spec["camera"]]

    Device = strict("CyclesDevice", "use type name")

    class CyclesPreferences(Strict):
        ALLOWED = frozenset("compute_device_type devices".split())
        def get_devices(self):
            pass
    cycles_prefs = CyclesPreferences(compute_device_type='NONE', devices=[Device(use=False, type=t, name=t) for t in ("OPTIX", "CUDA", "METAL", "CPU")])
    Addon = strict("Addon", "preferences")
    Preferences = strict("Preferences", "addons")
    Window = strict("Window", "scene")

    class Context(Strict):
        ALLOWED = frozenset("window preferences".split())
        def evaluated_depsgraph_get(self):
            return "depsgraph"

    class WmOps(Strict):
        def save_mainfile(self):
            calls["save"] += 1
        def save_as_mainfile(self, filepath):
            calls["save_as"] += 1
            bpy.data.filepath = filepath

    class RenderOps(Strict):
        def render(self, animation=False, write_still=False):
            base = bpy.context.window.scene.render.filepath
            open(base + ("0001-0097.mp4" if animation else ".png"), "w").close()

    version = tuple(extra.get("version", [5, 2, 2]))
    bpy = strict("bpy", "app data context ops")(
        app=strict("App", "version version_string")(version=version, version_string=".".join(str(v) for v in version)),
        data=strict("BlendData", "scenes objects cameras actions filepath")(scenes=Scenes(), objects=Objects(), cameras=Cameras(), actions=Actions(), filepath=extra.get("filepath", "shots.blend")),
        context=Context(window=Window(scene=None), preferences=Preferences(addons={"cycles": Addon(preferences=cycles_prefs)})),
        ops=strict("Ops", "wm render")(wm=WmOps(), render=RenderOps()))

    class Matrix:
        @staticmethod
        def Identity(n):
            return "identity%d" % n
    mathutils = types.ModuleType("mathutils")
    mathutils.Matrix = Matrix
    sys.modules["bpy"], sys.modules["mathutils"] = bpy, mathutils
    if extra.get("touch"):
        touch(bpy, extra["touch"])
    result = load().run({"job": job_file, "result": result_file})
    scene = scenes.get("S010")
    seen["actions"] = [{"name": a.name, "slots": [[t, n] for t, n, _ in a.slots],
                        "curves": [[c.data_path, c.array_index, groups[id(c)], id(c) in updated,
                                    [[list(k.co), k.interpolation, k.handle_left_type, list(k.handle_left), list(k.handle_right)] for k in c.keyframe_points]]
                                   for layer in a.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves]}
                       for a in action_records if not a.name.endswith("Old")]
    seen["objects"] = {n: {"type": o.type, "mode": o.rotation_mode, "parent": o.parent.name if o.parent is not None else None, "rotation": list(o.rotation_euler)} for n, o in objects.items()}
    seen["saved"] = [calls["save"], calls["save_as"]]
    seen["fps"] = [scene.render.fps, scene.render.fps_base, scene.frame_start, scene.frame_end] if scene else None
    seen["engine"] = scene.render.engine if scene else None
    seen["activeCamera"] = scene.camera.name if scene and scene.camera is not None else None
    seen["cleared"], seen["removed"], seen["madeScenes"] = calls["cleared"], calls["removed"], made_scenes
    seen["gpu"] = [cycles_prefs.compute_device_type, [d.type for d in cycles_prefs.devices if d.use], scene.cycles.device if scene else None]
else:
    # The names below are the ones the two Unreal probe reports (camera-probe-unreal.md and
    # camera-probe-unreal-2.md, Unreal Engine 5.8.3) show being read, set or called.
    #
    # Report 1, 2.1: AssetToolsHelpers.get_asset_tools().create_asset, LevelSequence, LevelSequenceFactoryNew,
    #   FrameRate, seq.set_display_rate, set_tick_resolution, set_playback_start, set_playback_end
    # Report 1, 2.2: get_editor_subsystem, EditorActorSubsystem, spawn_actor_from_class, CineCameraActor, Vector,
    #   Rotator, seq.add_possessable, add_spawnable_from_class, get_cine_camera_component
    # Report 1, 2.3 and 2.4: binding.add_track, MovieScene3DTransformTrack, add_section, set_range,
    #   get_all_channels, get_editor_property("channel_name"), add_key, FrameNumber, MovieSceneTimeUnit.DISPLAY_RATE,
    #   MovieSceneKeyInterpolation, key.set/get_interpolation_mode, set/get_tangent_mode, set/get_tangent_weight_mode,
    #   set/get_arrive_tangent, set/get_leave_tangent, set_arrive_tangent_weight, set_leave_tangent_weight,
    #   RichCurveInterpMode, RichCurveTangentMode, RichCurveTangentWeightMode, get_keys, get_time().frame_number.value,
    #   get_value, evaluate_keys(seq.make_range(frame, 1), rate)
    # Report 1, 2.5: MovieSceneFloatTrack, set_property_name_and_path
    # Report 1, 2.7: MovieSceneCameraCutTrack, seq.add_track, set_camera_binding_id, seq.get_binding_id
    # Report 1, Part 4: comp.filmback (sensor_width, sensor_height), focus_settings (focus_method), lens_settings
    #   (min/max_focal_length, min/max_f_stop), set_editor_property, CameraFocusMethod.MANUAL, set_actor_label,
    #   get_actor_label, get_all_level_actors, destroy_actor, EditorAssetLibrary.does_asset_exist, delete_asset,
    #   save_loaded_asset, LevelSequenceEditorBlueprintLibrary.close_level_sequence, set_display_name
    # Report 1, Part 5: MoviePipelineQueueSubsystem, allocate_new_job, MoviePipelineExecutorJob, job_name, sequence,
    #   map, SoftObjectPath, get_configuration, find_or_add_setting_by_class, MoviePipelineOutputSetting
    #   (output_directory, output_resolution, file_name_format), DirectoryPath, IntPoint,
    #   MoviePipelineDeferredPassBase, MoviePipelineMP4EncoderOutput, MoviePipelineImageSequenceOutput_PNG,
    #   MoviePipelineAntiAliasingSetting (spatial_sample_count, temporal_sample_count),
    #   MoviePipelineConsoleVariableSetting.add_or_update_console_variable, MoviePipelinePrimaryConfig, copy_from,
    #   MoviePipelinePIEExecutor, is_rendering
    # Report 2, 1: EditorLoadingAndSavingUtils.load_map, save_map, EditorLevelLibrary (get_editor_world,
    #   spawn_actor_from_class, get_all_level_actors, destroy_actor), get_object_template().get_editor_property(
    #   "camera_component"), LevelSequencePlayer.create_level_sequence_player, MovieSceneSequencePlaybackSettings,
    #   MovieSceneSequencePlaybackParams (position_type, frame, update_method), MovieScenePositionType.FRAME,
    #   FrameTime, UpdatePositionMethod.JUMP, set_playback_position, get_bound_objects, set_parent, stop,
    #   binding.get_tracks, get_bindings, get_display_name, get_parent().is_valid(), load_asset, get_sections,
    #   find_tracks_by_type, get_start_frame, get_end_frame, get_camera_binding_id().get_editor_property("guid"),
    #   find_binding_by_id, get_actor_location, get_actor_rotation, current_focal_length, current_aperture,
    #   focus_settings.manual_focus_distance, get_leave_tangent_weight
    # Report 2, 7: new_object, MoviePipelineQueue, get_transient_package, render_queue_instance_with_executor,
    #   override_existing_output, and a value kept on the unreal module between calls
    #
    # GATED: the four calls the script makes that no report ran. A stand-in refuses each unless the test serves
    # it, and the script has to survive the refusal with a warning that names the call.
    GATED.update({"SystemLibrary": ("get_engine_version",), "Sequence": ("get_playback_start", "get_playback_end"), "Key": ("get_arrive_tangent_weight",)})

    class Enum:
        def __init__(self, name):
            self.name = name
        def __str__(self):
            return "<%s: 0>" % self.name

    def enums(kind, names):
        return strict(kind, " ".join(names))(**{n: Enum(kind + "." + n) for n in names})

    def marker(kind):
        return type(kind, (), {"kind": kind})

    class Key(Strict):
        ALLOWED = frozenset("frame value sub added_as interp tangent_mode weight_mode arrive leave arrive_w leave_w".split())
        def set_interpolation_mode(self, v): self.interp = v
        def set_tangent_mode(self, v): self.tangent_mode = v
        def set_tangent_weight_mode(self, v): self.weight_mode = v
        def set_arrive_tangent(self, v): self.arrive = v
        def set_leave_tangent(self, v): self.leave = v
        def set_arrive_tangent_weight(self, v): self.arrive_w = v
        def set_leave_tangent_weight(self, v): self.leave_w = v
        def get_time(self): return types.SimpleNamespace(frame_number=types.SimpleNamespace(value=self.frame))
        def get_value(self): return self.value
        def get_interpolation_mode(self): return self.interp
        def get_tangent_mode(self): return self.tangent_mode
        def get_tangent_weight_mode(self): return self.weight_mode
        def get_arrive_tangent(self): return self.arrive
        def get_leave_tangent(self): return self.leave
        def _um_get_arrive_tangent_weight(self): return self.arrive_w
        def get_leave_tangent_weight(self): return self.leave_w

    class Channel(Strict):
        ALLOWED = frozenset("name keys".split())
        def get_editor_property(self, prop):
            assert prop == "channel_name", prop
            return self.name
        def add_key(self, frame, value, sub, unit, interp):
            assert unit is unreal.MovieSceneTimeUnit.DISPLAY_RATE
            k = Key(frame=frame, value=value, sub=sub, added_as=interp, interp=Enum("RichCurveInterpMode.RCIM_" + interp.name.split(".")[1]), tangent_mode=Enum("RichCurveTangentMode.RCTM_AUTO"),
                    weight_mode=Enum("RichCurveTangentWeightMode.RCTWM_WEIGHTED_NONE"), arrive=0.0, leave=0.0, arrive_w=0.0, leave_w=0.0)
            self.keys.append(k)
            return k
        def get_keys(self): return self.keys
        def evaluate_keys(self, rng, rate): return [self.keys[0].value]

    class Section(Strict):
        ALLOWED = frozenset("channels range binding".split())
        def set_range(self, a, b): self.range = [a, b]
        def get_all_channels(self): return self.channels
        def set_camera_binding_id(self, b): self.binding = b
        def get_camera_binding_id(self):
            binding = self.binding
            class Id:
                def get_editor_property(self, prop):
                    assert prop == "guid", prop
                    return binding
            return Id()
        def get_start_frame(self): return self.range[0]
        def get_end_frame(self): return self.range[1]

    class Track(Strict):
        ALLOWED = frozenset("kind sections display path".split())
        def add_section(self):
            names = ["Location.X", "Location.Y", "Location.Z", "Rotation.X", "Rotation.Y", "Rotation.Z", "Scale.X", "Scale.Y", "Scale.Z"] if self.kind == "MovieScene3DTransformTrack" else ["None"]
            s = Section(channels=[Channel(name=n, keys=[]) for n in names], range=None, binding=None)
            self.sections.append(s)
            return s
        def set_property_name_and_path(self, name, path): self.display, self.path = name, path
        def get_display_name(self): return self.display
        def get_sections(self): return self.sections

    class MovieSceneSpawnTrack(Track):
        pass

    def new_track(kind, cls=Track):
        return cls(kind=kind, sections=[], display="Transform", path=None)

    class Parent:
        def __init__(self, parent): self.parent = parent
        def is_valid(self): return self.parent is not None
        def get_display_name(self): return self.parent.name

    FilmBack = strict("CameraFilmbackSettings", "sensor_width sensor_height")
    Focus = strict("CameraFocusSettings", "focus_method manual_focus_distance")
    Lens = strict("CameraLensSettings", "min_focal_length max_focal_length min_f_stop max_f_stop")

    class Component(Strict):
        ALLOWED = frozenset("owner filmback focus_settings lens_settings current_focal_length current_aperture props".split())
        def set_editor_property(self, name, value):
            assert name in ("filmback", "focus_settings", "lens_settings"), name
            self.props[name] = value

    def new_component(owner):
        return Component(owner=owner, filmback=FilmBack(sensor_width=24.89, sensor_height=18.67), focus_settings=Focus(focus_method=None, manual_focus_distance=600.0),
                         lens_settings=Lens(min_focal_length=4.0, max_focal_length=1000.0, min_f_stop=1.2, max_f_stop=22.0), current_focal_length=35.0, current_aperture=2.8, props={})

    class Template(Strict):
        ALLOWED = frozenset(["comp"])
        def get_editor_property(self, prop):
            assert prop == "camera_component", prop
            return self.comp

    class Binding(Strict):
        ALLOWED = frozenset("name parent tracks actor template".split())
        def add_track(self, cls):
            t = new_track(cls.kind)
            self.tracks.append(t)
            return t
        def get_tracks(self): return self.tracks
        def get_display_name(self): return self.name
        def set_display_name(self, n):
            renamed.append([n, sum(len(c.keys) for t in self.tracks for s in t.sections for c in s.channels)])
            self.name = n
        def get_parent(self): return Parent(self.parent)
        def set_parent(self, p): self.parent = p
        def get_object_template(self): return self.template
    renamed = []

    class CineCameraActor(Strict):
        kind = "CineCameraActor"
        ALLOWED = frozenset("label comp".split())
        def __init__(self, label="CineCameraActor"):
            Strict.__init__(self, label=label, comp=None)
            self.comp = new_component(self)
        def get_actor_label(self): return self.label
        def set_actor_label(self, l): self.label = l
        def get_cine_camera_component(self): return self.comp
        def get_actor_location(self): return types.SimpleNamespace(x=-600.0, y=0.0, z=160.0)
        def get_actor_rotation(self): return types.SimpleNamespace(roll=0.0, pitch=-2.0, yaw=0.0)

    class Sequence(Strict):
        ALLOWED = frozenset("bindings tracks rates playback".split())
        def set_display_rate(self, r): self.rates["display"] = r
        def set_tick_resolution(self, r): self.rates["tick"] = r
        def set_playback_start(self, f): self.playback["start"] = f
        def set_playback_end(self, f): self.playback["end"] = f
        def _um_get_playback_start(self): return self.playback["start"]
        def _um_get_playback_end(self): return self.playback["end"]
        def add_possessable(self, obj):
            owner = obj if isinstance(obj, CineCameraActor) else None
            parent = next((b for b in self.bindings if b.actor is not None and b.actor is obj.owner), None) if owner is None else None
            b = Binding(name=(obj.label if owner else "CameraComponent"), parent=parent, tracks=[], actor=owner, template=None)
            self.bindings.append(b)
            return b
        def add_spawnable_from_class(self, cls):
            assert cls is CineCameraActor
            b = Binding(name="Cine Camera Actor", parent=None, tracks=[new_track("spawn", MovieSceneSpawnTrack)], actor=None, template=Template(comp=new_component(None)))
            self.bindings.append(b)
            return b
        def add_track(self, cls):
            t = new_track(cls.kind)
            self.tracks.append(t)
            return t
        def find_tracks_by_type(self, cls): return [t for t in self.tracks if t.kind == cls.kind]
        def get_binding_id(self, b): return b
        def find_binding_by_id(self, b): return b
        def get_bindings(self): return self.bindings
        def make_range(self, a, n): return (a, n)

    seq = Sequence(bindings=[], tracks=[], rates={}, playback={})
    level = [CineCameraActor(label) for label in extra.get("level", [])]
    counts = {"spawned": 0, "destroyed": [], "loaded": [], "mapSaved": 0, "deleted": [], "worlds": 0, "players": 0, "queues": 0, "renders": 0, "closed": 0}

    class LevelCalls(Strict):
        def get_all_level_actors(self): return list(level)
        def spawn_actor_from_class(self, cls, loc, rot):
            counts["spawned"] += 1
            a = CineCameraActor()
            level.append(a)
            return a
        def destroy_actor(self, a): counts["destroyed"].append(type(a).__name__)

    class EditorLevelLibrary(LevelCalls):
        def get_editor_world(self):
            counts["worlds"] += 1
            return "world"

    class PlayerActor:
        pass

    class Player(Strict):
        def set_playback_position(self, p):
            assert p.position_type is unreal.MovieScenePositionType.FRAME and p.update_method is unreal.UpdatePositionMethod.JUMP
        def stop(self): pass
        def get_bound_objects(self, binding):
            if binding.actor is not None:
                return [binding.actor] if binding.actor in level else []
            return [CineCameraActor("spawned")]

    class LevelSequencePlayer(Strict):
        def create_level_sequence_player(self, world, s, settings):
            assert world == "world" and s is seq
            counts["players"] += 1
            return (Player(), PlayerActor())

    class EditorLoadingAndSavingUtils(Strict):
        def load_map(self, path):
            counts["loaded"].append(path)
            return "world"
        def save_map(self, world, path):
            assert world == "world"
            counts["mapSaved"] += 1
            return True

    class EditorAssetLibrary(Strict):
        def does_asset_exist(self, path): return path in extra.get("assets", [])
        def delete_asset(self, path):
            counts["deleted"].append(path)
            return True
        def save_loaded_asset(self, asset): return True

    class LevelSequenceEditorBlueprintLibrary(Strict):
        def close_level_sequence(self): counts["closed"] += 1

    OutputSetting = strict("MoviePipelineOutputSetting", "output_directory output_resolution file_name_format override_existing_output")
    AntiAliasing = strict("MoviePipelineAntiAliasingSetting", "spatial_sample_count temporal_sample_count")

    class ConsoleVariables(Strict):
        ALLOWED = frozenset(["variables"])
        def add_or_update_console_variable(self, name, value): self.variables[name] = value

    class Config(Strict):
        ALLOWED = frozenset(["settings"])
        def find_or_add_setting_by_class(self, cls):
            made = {"MoviePipelineOutputSetting": lambda: OutputSetting(), "MoviePipelineAntiAliasingSetting": lambda: AntiAliasing(), "MoviePipelineConsoleVariableSetting": lambda: ConsoleVariables(variables={})}
            if cls.kind not in self.settings:
                self.settings[cls.kind] = made.get(cls.kind, lambda: cls())()
            return self.settings[cls.kind]

    class RenderJob(Strict):
        ALLOWED = frozenset("job_name sequence map config".split())
        def get_configuration(self): return self.config

    class Queue(Strict):
        ALLOWED = frozenset(["jobs"])
        def allocate_new_job(self, cls):
            assert cls.kind == "MoviePipelineExecutorJob"
            job = RenderJob(job_name=None, sequence=None, map=None, config=Config(settings={}))
            self.jobs.append(job)
            return job
    queues = []

    class QueueSubsystem(Strict):
        def is_rendering(self): return False
        def render_queue_instance_with_executor(self, queue, executor):
            assert queue in queues and executor.kind == "MoviePipelinePIEExecutor"
            counts["renders"] += 1
            return "executor"

    class Preset(Strict):
        ALLOWED = frozenset(["copied"])
        def copy_from(self, cfg): self.copied = cfg
    presets = []

    class AssetTools(Strict):
        def create_asset(self, name, folder, cls, factory):
            if cls.kind == "LevelSequence":
                return seq
            assert cls.kind == "MoviePipelinePrimaryConfig" and factory is None
            presets.append(Preset(copied=None))
            return presets[-1]

    class AssetToolsHelpers(Strict):
        def get_asset_tools(self): return AssetTools()

    class SystemLibrary(Strict):
        def _um_get_engine_version(self): return extra.get("version", "5.8.3-58210709+++UE5+Release-5.8")

    class PlaybackParams(Strict):
        ALLOWED = frozenset("position_type frame update_method".split())

    class Unreal(Strict):
        ALLOWED = frozenset("""FrameNumber FrameTime FrameRate Vector Rotator SoftObjectPath DirectoryPath IntPoint MovieSceneTimeUnit MovieSceneKeyInterpolation
            RichCurveInterpMode RichCurveTangentMode RichCurveTangentWeightMode MovieScenePositionType UpdatePositionMethod CameraFocusMethod CineCameraActor
            EditorActorSubsystem EditorLevelLibrary EditorLoadingAndSavingUtils EditorAssetLibrary LevelSequenceEditorBlueprintLibrary AssetToolsHelpers SystemLibrary
            LevelSequence LevelSequenceFactoryNew LevelSequencePlayer MovieSceneSequencePlaybackSettings MovieSceneSequencePlaybackParams MovieScene3DTransformTrack
            MovieSceneFloatTrack MovieSceneCameraCutTrack MoviePipelineQueue MoviePipelineQueueSubsystem MoviePipelineExecutorJob MoviePipelinePIEExecutor
            MoviePipelinePrimaryConfig MoviePipelineOutputSetting MoviePipelineDeferredPassBase MoviePipelineMP4EncoderOutput MoviePipelineImageSequenceOutput_PNG
            MoviePipelineAntiAliasingSetting MoviePipelineConsoleVariableSetting _pl_camera_render""".split())
        def get_editor_subsystem(self, cls):
            return {"EditorActorSubsystem": LevelCalls(), "MoviePipelineQueueSubsystem": QueueSubsystem()}[cls.kind]
        def load_asset(self, path): return seq
        def new_object(self, cls, outer):
            assert cls.kind == "MoviePipelineQueue" and outer == "transient"
            counts["queues"] += 1
            queues.append(Queue(jobs=[]))
            return queues[-1]
        def get_transient_package(self): return "transient"

    unreal = Unreal(
        FrameNumber=lambda n: n, FrameTime=lambda f, s: (f, s), FrameRate=lambda n, d: [n, d], Vector=lambda x, y, z: (x, y, z), Rotator=lambda r, p, y: (r, p, y),
        SoftObjectPath=lambda p: p, DirectoryPath=lambda p: p, IntPoint=lambda x, y: [x, y],
        MovieSceneTimeUnit=enums("MovieSceneTimeUnit", ["DISPLAY_RATE"]), MovieSceneKeyInterpolation=enums("MovieSceneKeyInterpolation", ["LINEAR", "CONSTANT", "BREAK"]),
        RichCurveInterpMode=enums("RichCurveInterpMode", ["RCIM_LINEAR", "RCIM_CONSTANT", "RCIM_CUBIC"]), RichCurveTangentMode=enums("RichCurveTangentMode", ["RCTM_BREAK"]),
        RichCurveTangentWeightMode=enums("RichCurveTangentWeightMode", ["RCTWM_WEIGHTED_NONE", "RCTWM_WEIGHTED_LEAVE", "RCTWM_WEIGHTED_ARRIVE", "RCTWM_WEIGHTED_BOTH"]),
        MovieScenePositionType=enums("MovieScenePositionType", ["FRAME"]), UpdatePositionMethod=enums("UpdatePositionMethod", ["JUMP"]), CameraFocusMethod=enums("CameraFocusMethod", ["MANUAL"]),
        CineCameraActor=CineCameraActor, EditorLevelLibrary=EditorLevelLibrary(), EditorLoadingAndSavingUtils=EditorLoadingAndSavingUtils(), EditorAssetLibrary=EditorAssetLibrary(),
        LevelSequenceEditorBlueprintLibrary=LevelSequenceEditorBlueprintLibrary(), AssetToolsHelpers=AssetToolsHelpers(), SystemLibrary=SystemLibrary(), LevelSequencePlayer=LevelSequencePlayer(),
        MovieSceneSequencePlaybackSettings=lambda: "settings", MovieSceneSequencePlaybackParams=PlaybackParams, LevelSequenceFactoryNew=lambda: "factory",
        **{kind: marker(kind) for kind in ("EditorActorSubsystem", "LevelSequence", "MovieScene3DTransformTrack", "MovieSceneFloatTrack", "MovieSceneCameraCutTrack", "MoviePipelineQueue",
                                           "MoviePipelineQueueSubsystem", "MoviePipelineExecutorJob", "MoviePipelinePIEExecutor", "MoviePipelinePrimaryConfig", "MoviePipelineOutputSetting",
                                           "MoviePipelineDeferredPassBase", "MoviePipelineMP4EncoderOutput", "MoviePipelineImageSequenceOutput_PNG", "MoviePipelineAntiAliasingSetting",
                                           "MoviePipelineConsoleVariableSetting")})
    sys.modules["unreal"] = unreal
    if extra.get("touch"):
        touch(unreal, extra["touch"])
    mod = load()
    if extra.get("argv"):
        sys.argv = extra["argv"]
        print("FRESH " + json.dumps(mod._fresh(sys.argv)))
        result = mod.run(sys.argv[1:]) if mod._fresh(sys.argv) else {"ok": None}
    else:
        result = mod.run(extra.get("args", {"job": job_file, "result": result_file}))

    def keys_of(ch):
        return [[k.frame, k.sub, k.value, str(k.added_as), str(k.interp), str(k.weight_mode), k.arrive, k.arrive_w, k.leave, k.leave_w] for k in ch.keys]
    seen["bindings"] = [[b.name, b.parent.name if b.parent else None, [type(t).__name__ + ":" + t.display for t in b.tracks]] for b in seq.bindings]
    seen["channels"] = {(t.display if c.name == "None" else c.name): keys_of(c) for b in seq.bindings for t in b.tracks for s in t.sections for c in s.channels if c.keys}
    seen["paths"] = [t.path for b in seq.bindings for t in b.tracks if t.path]
    seen["cut"] = [[s.range, s.binding.name] for t in seq.tracks for s in t.sections]
    seen["sequence"] = {"rates": seq.rates, "playback": seq.playback}
    seen["level"] = [a.label for a in level]
    seen["lib"] = {"spawned": counts["spawned"], "destroyed": counts["destroyed"]}
    seen["loaded"], seen["mapSaved"], seen["deleted"] = counts["loaded"], counts["mapSaved"], counts["deleted"]
    seen["lens"] = sorted(level[0].comp.props) if level else []
    seen["queue"] = [counts["queues"], counts["renders"]]
    seen["worlds"], seen["players"], seen["renamed"] = counts["worlds"], counts["players"], renamed
    seen["presets"] = len([p for p in presets if p.copied is not None])

print("SEEN " + json.dumps({"ok": result["ok"], "error": result.get("error"), "seen": seen, "violations": VIOLATIONS, "unmeasured": UNMEASURED}, default=str))
`;

/** The four calls the Unreal script makes that no probe ran: a stand-in refuses each unless a test serves it. */
const UNMEASURED = ["get_engine_version", "get_playback_start", "get_playback_end", "get_arrive_tangent_weight"];
const SERVED = { served: UNMEASURED };

function standIn(tool, job, extra = {}) {
  const dir = tempDir("cam-py-");
  const harness = write(dir, "harness.py", HARNESS);
  const jobFile = write(dir, "the job.json", JSON.stringify(job)), resultFile = path.join(dir, "the result.json");
  const r = spawnSync(python, ["-I", "-B", harness, tool, PY[tool], jobFile, resultFile, JSON.stringify(extra)], { encoding: "utf8" });
  const line = r.stdout.split("\n").find((l) => l.startsWith("SEEN "));
  assert.ok(line, `the stand-in run printed no summary:\n${r.stdout}\n${r.stderr}`);
  const marker = r.stdout.split("\n").filter((l) => l.startsWith(`${native.MARKER} `));
  if (!extra.allowViolations) assert.deepEqual(JSON.parse(line.slice(5)).violations, [], "a stand-in was asked for a name no probe report shows");
  return { ...JSON.parse(line.slice(5)), stdout: r.stdout, marker, result: fs.existsSync(resultFile) ? JSON.parse(read(resultFile)) : null, jobFile, resultFile, dir };
}

const blenderJob = (move, actions = ["apply", "readback"], render = null, target = {}) => native.buildJob({ tool: "blender", actions, target: { scene: "S010", camera: "ShotCam", file: "/tmp/shots.blend", replace: false, ...target },
  move: { id: move.name, sha256: contentHash(move) }, native: native.toBlender(move), render });
const unrealJob = (move, target = {}, actions = ["apply", "readback"], render = null) => native.buildJob({ tool: "unreal", actions, move: { id: move.name, sha256: contentHash(move) }, native: native.toUnreal(move), render,
  target: { sequence: "/Game/Shots/S010", camera: "ShotCam", binding: "spawnable", map: "/Game/Maps/Stage", route: "commandlet", replace: false, saveMap: true, ...target } });

test("the Blender script against a stand-in bpy: it writes the job's keys untouched into slotted actions, reads every frame back, and saves", { skip: noPython }, () => {
  const job = blenderJob(ACCEPTANCE);
  const run = standIn("blender", job);
  assert.equal(run.ok, true, run.error);
  assert.equal(run.marker.length, 1, "one marker line");
  assert.deepEqual(JSON.parse(run.marker[0].slice(native.MARKER.length + 1)), run.result, "the line and the file are the same JSON");
  assert.deepEqual(Object.keys(run.result), ["schema", "ok", "tool", "version", "measuredOn", "move", "created", "readback", "render", "warnings", "error", "saved"]);
  assert.deepEqual([run.result.schema, run.result.tool, run.result.version, run.result.move.sha256, run.result.readback.samples.length, run.result.readback.frameStart], [1, "blender", "5.2.2", job.move.sha256, 97, 1]);
  assert.equal(native.judgeRun({ tool: "blender", status: 0, resultText: read(run.resultFile), expect: job.move }).ok, true);
  assert.deepEqual(run.seen.actions.map((a) => [a.name, a.slots]), [["ShotCamMove", [["OBJECT", "ShotCam"], ["CAMERA", "ShotCamData"]]]]);
  const wanted = job.native.slots.flatMap((s) => s.curves.map((c) => [c.path, c.index, s.group, true, c.keys.map((k) => [[k.frame, k.value], k.interp, "FREE", k.left, k.right])]));
  assert.deepEqual(run.seen.actions[0].curves, wanted, "every key, interpolation and handle is the job's, and every curve is updated");
  assert.deepEqual(run.seen.objects.ShotCam, { type: "CAMERA", mode: "XYZ", parent: null, rotation: job.native.objects[0].rotation });
  assert.deepEqual([run.seen.saved, run.seen.fps], [[1, 0], [24, 1, 1, 97]]);
  assert.match(run.result.warnings.join("\n"), /zero-length handle/, "the conversion's warnings travel into the result");

  const rolled = standIn("blender", blenderJob(withChannels({ roll: { keys: [{ t: 0, v: 0, out: "linear" }, { t: 4, v: 10 }] } })), { filepath: "" });
  assert.equal(rolled.ok, true, rolled.error);
  assert.deepEqual(rolled.seen.actions.map((a) => [a.name, a.slots]), [["ShotCamAimMove", [["OBJECT", "ShotCam_Aim"]]], ["ShotCamMove", [["CAMERA", "ShotCamData"]]]], "the aim has its own action");
  assert.deepEqual([rolled.seen.objects.ShotCam_Aim.type, rolled.seen.objects.ShotCam_Aim.mode, rolled.seen.objects.ShotCam.parent, rolled.seen.objects.ShotCam.rotation], ["EMPTY", "YXZ", "ShotCam_Aim", [Math.PI / 2, 0, 0]]);
  assert.deepEqual(rolled.seen.saved, [0, 1], "a file with no path yet is saved under the job's");
});

test("the Blender script refuses a build below 5.0, warns off the measured one, and will not take over an object that is not a camera", { skip: noPython }, () => {
  const old = standIn("blender", blenderJob(ACCEPTANCE), { version: [4, 5, 1] });
  assert.equal(old.ok, false);
  assert.match(old.result.error, /RuntimeError: Blender 4\.5\.1 is too old/);
  assert.deepEqual(old.seen.actions, [], "nothing was built");
  assert.match(standIn("blender", blenderJob(ACCEPTANCE), { version: [5, 0, 0] }).result.warnings.join("\n"), /this is Blender 5\.0\.0; the calls this script makes were measured on 5\.2\.2 LTS/);
  const taken = standIn("blender", blenderJob(ACCEPTANCE), { existing: { ShotCam: "MESH" } });
  assert.match(taken.result.error, /an object named ShotCam is in the file and is not a camera/);
  assert.match(standIn("blender", { ...blenderJob(ACCEPTANCE), tool: "unreal" }).result.error, /this script reads schema 1 jobs for blender/);
});

test("the stand-ins are strict: a name no probe report shows is refused and recorded, for either tool", { skip: noPython }, () => {
  for (const [tool, job, invented, known] of [
    ["blender", blenderJob(ACCEPTANCE), ["data.objects.fetch", "data.keyframes", "context.active_camera"], "data.objects.get"],
    ["unreal", unrealJob(ACCEPTANCE), ["EditorLevelLibrary.get_world", "SequencerTools", "EditorAssetLibrary.save_asset"], "EditorLevelLibrary.get_editor_world"],
  ]) {
    for (const name of invented) {
      const run = standIn(tool, job, { touch: name, allowViolations: true });
      assert.equal(run.violations.length, 1, `${tool}: ${name} is not in the reports, and the stand-in said so: ${JSON.stringify(run.violations)}`);
      assert.throws(() => standIn(tool, job, { touch: name }), /a stand-in was asked for a name no probe report shows/, "and a run that touched it fails its test");
    }
    assert.deepEqual(standIn(tool, job, { touch: known }).violations, [], `${tool}: ${known} is a measured name`);
  }
  // a misspelling inside the script itself: one letter off a measured call fails the whole run
  const dir = tempDir("cam-typo-");
  const typo = write(dir, "camera_blender.py", read(PY.blender).replace("bpy.data.scenes.get(name)", "bpy.data.scenes.fetch(name)"));
  const harness = write(dir, "harness.py", HARNESS), jobFile = write(dir, "job.json", JSON.stringify(blenderJob(ACCEPTANCE)));
  const r = spawnSync(python, ["-I", "-B", harness, "blender", typo, jobFile, path.join(dir, "result.json"), "{}"], { encoding: "utf8" });
  const seen = JSON.parse(r.stdout.split("\n").find((l) => l.startsWith("SEEN ")).slice(5));
  assert.deepEqual([seen.ok, seen.violations], [false, ["Scenes.fetch"]]);
  assert.match(seen.error, /AttributeError: Scenes has no 'fetch' in the probe reports/);
});

test("the Blender script takes over nothing a person made unless the job says replace, and says what a reuse changed", { skip: noPython }, () => {
  // a camera that already plays an action, in a scene at another rate and range
  const mine = { existing: { ShotCam: "CAMERA" }, keyed: ["ShotCam"], scene: { fps: 30, frame_end: 240 } };
  const refused = standIn("blender", blenderJob(ACCEPTANCE), mine);
  assert.equal(refused.ok, false);
  assert.match(refused.result.error, /RuntimeError: the scene S010 runs at 30 fps \(base 1\.0\) and the move is at 24 \(base 1\); the scene S010 plays frames 1 to 240 and the move needs 1 to 97; the camera ShotCam already has animation, which would be cleared\. Nothing was changed\. Pass --replace/);
  assert.deepEqual([refused.seen.saved, refused.seen.actions, refused.seen.cleared, refused.seen.fps], [[0, 0], [], [], [30, 1, 1, 240]], "nothing was cleared, built, set or saved");
  // each reason alone refuses
  for (const [extra, rx] of [
    [{ existing: { ShotCam: "CAMERA" }, keyed: ["ShotCam"] }, /^RuntimeError: the camera ShotCam already has animation/],
    [{ existing: { ShotCam: "CAMERA", Rig: "EMPTY" }, parents: { ShotCam: "Rig" } }, /^RuntimeError: the camera ShotCam is parented to Rig, which would be undone/],
    [{ scene: { fps_base: 1.001 } }, /^RuntimeError: the scene S010 runs at 24 fps \(base 1\.001\)/],
    [{ scene: { frame_start: 101, frame_end: 197 } }, /^RuntimeError: the scene S010 plays frames 101 to 197/],
  ]) {
    const run = standIn("blender", blenderJob(ACCEPTANCE), extra);
    assert.equal(run.ok, false, JSON.stringify(extra));
    assert.match(run.result.error, rx);
    assert.deepEqual(run.seen.saved, [0, 0]);
  }
  // with replace the same file is taken over: the old move is cleared, the rate and range set, the file saved
  const taken = standIn("blender", blenderJob(ACCEPTANCE, ["apply", "readback"], null, { replace: true }), mine);
  assert.equal(taken.ok, true, taken.error);
  assert.deepEqual([taken.seen.saved, taken.seen.fps, taken.seen.cleared.includes("ShotCam"), taken.seen.actions.map((a) => a.name)], [[1, 0], [24, 1, 1, 97], true, ["ShotCamMove"]]);
  assert.equal(taken.result.created.find((c) => c.kind === "camera").reused, true);
  // a camera with no animation and no parent, in a scene already at the move's rate and range, needs no replace
  const plain = standIn("blender", blenderJob(ACCEPTANCE), { existing: { ShotCam: "CAMERA", Hero: "CAMERA" }, scene: { camera: "Hero" } });
  assert.equal(plain.ok, true, plain.error);
  assert.equal(plain.seen.activeCamera, "ShotCam");
  assert.match(plain.result.warnings.join("\n"), /the scene's active camera was Hero and is now ShotCam/);
  // a scene that is not in the file is made, and nothing is refused
  const fresh = standIn("blender", blenderJob(ACCEPTANCE), { scene: { missing: true }, filepath: "" });
  assert.deepEqual([fresh.ok, fresh.seen.madeScenes, fresh.seen.fps, fresh.seen.saved], [true, ["S010"], [24, 1, 1, 97], [0, 1]]);
});

test("the Blender script renders a preview as one .mp4 and a final as 000000.png upward, with the job's settings", { skip: noPython }, () => {
  const out = tempDir("cam-out-");
  const render = (quality, opts) => ({ quality, out, name: "candidate", size: [640, 360], settings: { ...native.renderSettings("blender", quality, opts), frames: [1, 5] } });
  const preview = standIn("blender", blenderJob(ACCEPTANCE, ["render"], render("preview")), { existing: { ShotCam: "CAMERA" } });
  assert.equal(preview.ok, true, preview.error);
  assert.deepEqual(preview.result.render.files, [path.join(out, "candidate.mp4")]);
  assert.deepEqual(fs.readdirSync(out), ["candidate.mp4"], "the video Blender named with its frame range is renamed");
  assert.equal(preview.seen.engine, "BLENDER_WORKBENCH");
  const final = standIn("blender", blenderJob(ACCEPTANCE, ["render"], { ...render("final"), out: path.join(out, "frames", "candidate") }), { existing: { ShotCam: "CAMERA" } });
  assert.equal(final.ok, true, final.error);
  assert.deepEqual(fs.readdirSync(path.join(out, "frames", "candidate")).sort(), ["000000.png", "000001.png", "000002.png", "000003.png", "000004.png"]);
  assert.deepEqual([final.result.render.files.length, final.result.render.frames, final.seen.engine], [5, [1, 5], "BLENDER_EEVEE"]);
  assert.match(standIn("blender", blenderJob(ACCEPTANCE, ["render"], render("preview"))).result.error, /has no camera named ShotCam: apply the move first/);
  // Cycles on a GPU: the job's GPU type is the one switched on, and only its devices
  for (const platform of ["win32", "darwin"]) {
    const gpu = standIn("blender", blenderJob(ACCEPTANCE, ["render"], { ...render("final", { engine: "cycles", device: "gpu", platform }), out: path.join(out, "gpu", platform) }), { existing: { ShotCam: "CAMERA" } });
    assert.equal(gpu.ok, true, gpu.error);
    const type = platform === "darwin" ? "METAL" : "OPTIX";
    assert.deepEqual(gpu.seen.gpu, [type, [type], "GPU"]);
  }
});

test("the Unreal script against a stand-in unreal: a spawnable camera through a sequence player, the job's keys and weights untouched, a read-back of every frame", { skip: noPython }, () => {
  const job = unrealJob(ACCEPTANCE);
  const run = standIn("unreal", job, SERVED);
  assert.equal(run.ok, true, run.error);
  assert.equal(run.marker.length, 1);
  assert.deepEqual(Object.keys(run.result), ["schema", "ok", "tool", "version", "measuredOn", "move", "created", "readback", "render", "warnings", "error", "seconds"]);
  assert.deepEqual(run.result.warnings, [], "5.8.3 is the measured build");
  assert.deepEqual(run.seen.bindings, [
    ["ShotCam", null, ["MovieSceneSpawnTrack:Transform", "Track:Transform"]],
    ["CameraComponent", "ShotCam", ["Track:CurrentFocalLength", "Track:ManualFocusDistance", "Track:CurrentAperture"]],
  ], "the spawned camera's component is bound and moved under the spawnable, and the spawn track is kept");
  assert.deepEqual(run.seen.paths, ["CurrentFocalLength", "FocusSettings.ManualFocusDistance", "CurrentAperture"]);
  assert.deepEqual([run.seen.sequence, run.seen.cut, run.seen.loaded, run.seen.mapSaved, run.seen.lib], [{ rates: { display: [24, 1], tick: [24000, 1] }, playback: { start: 0, end: 97 } }, [[[0, 97], "ShotCam"]], ["/Game/Maps/Stage"], 0, { spawned: 0, destroyed: ["PlayerActor", "PlayerActor"] }]);
  assert.deepEqual(run.seen.renamed, [["ShotCam", 8]], "the binding is named once its eight transform keys are in, the order the probe measured");
  const stored = (name) => run.seen.channels[name].map(([frame, sub, value, addedAs, interp, weightMode, arrive, arriveW, leave, leaveW]) => ({ frame, sub, value, addedAs, interp, weightMode, arrive: { tangent: arrive, weight: arriveW }, leave: { tangent: leave, weight: leaveW } }));
  const asStored = (k) => ({ frame: k.frame, sub: k.sub, value: k.value, addedAs: `<MovieSceneKeyInterpolation.${k.interp === "cubic" || k.weightMode !== "none" ? "BREAK" : k.interp.toUpperCase()}: 0>`,
    interp: `<RichCurveInterpMode.RCIM_${k.interp.toUpperCase()}: 0>`, weightMode: `<RichCurveTangentWeightMode.RCTWM_WEIGHTED_${k.weightMode.toUpperCase()}: 0>`, arrive: k.arrive, leave: k.leave });
  for (const [name, keys] of Object.entries(job.native.transform)) assert.deepEqual(stored(name), keys.map(asStored), name);
  assert.deepEqual(stored("CurrentFocalLength"), job.native.floats[0].keys.map(asStored));
  assert.deepEqual(stored("ManualFocusDistance"), job.native.floats[1].keys.map(asStored));
  assert.equal("Scale.X" in run.seen.channels, false, "scale is left as the camera has it");
  const rb = run.result.readback;
  assert.deepEqual([rb.camera, rb.samples.length, rb.samples[0].frame, rb.samples.at(-1).frame, rb.playback, rb.cut, rb.player.resolved], ["ShotCam", 97, 0, 96, { start: 0, end: 97 }, [[0, 97, "ShotCam"]], 1]);
  assert.deepEqual(Object.keys(rb.samples[0].values).sort(), ["CurrentAperture", "CurrentFocalLength", "Location.X", "Location.Y", "Location.Z", "ManualFocusDistance", "Rotation.X", "Rotation.Y", "Rotation.Z"]);
  assert.deepEqual(rb.keys["Location.X"].map((k) => [k.frame, k.value, k.interp, k.tangentMode, k.weightMode]), [[0, -600, "RCIM_CUBIC", "RCTM_BREAK", "RCTWM_WEIGHTED_LEAVE"], [96, -250, "RCIM_CUBIC", "RCTM_BREAK", "RCTWM_WEIGHTED_ARRIVE"]], "the keys read back as the probe stored them");
  assert.deepEqual(rb.keys["Rotation.Z"].map((k) => [k.frame, k.value, k.interp]), [[0, 0, "RCIM_LINEAR"], [96, -8, "RCIM_LINEAR"]]);
  assert.equal(native.verify(ACCEPTANCE, { ...run.result, readback: { ...rb, samples: unrealSamples(), player: { ...rb.player, samples: [] } } }).ok, true, "the result's shape is the one verify reads");
});

test("the Unreal script reuses a possessed camera it finds by name and never respawns one; it refuses an existing sequence without --replace", { skip: noPython }, () => {
  const possess = unrealJob(ACCEPTANCE, { binding: "possessable" });
  const found = standIn("unreal", possess, { level: ["Other", "ShotCam"], ...SERVED });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual([found.seen.lib.spawned, found.seen.level, found.result.created.cameraReused, found.seen.mapSaved], [0, ["Other", "ShotCam"], true, 1]);
  assert.equal(found.seen.lib.destroyed.includes("CineCameraActor"), false, "no camera is ever destroyed");
  assert.deepEqual(found.seen.bindings.map((b) => b.slice(0, 2)), [["ShotCam", null], ["CameraComponent", "ShotCam"]]);
  const fresh = standIn("unreal", possess, { level: ["Other"], ...SERVED });
  assert.deepEqual([fresh.ok, fresh.seen.lib.spawned, fresh.seen.level, fresh.result.created.cameraReused], [true, 1, ["Other", "ShotCam"], false]);
  assert.deepEqual(found.seen.lens, [], "the lens of the first actor in the level, which is not the camera, is not touched");
  const exists = standIn("unreal", unrealJob(ACCEPTANCE), { assets: ["/Game/Shots/S010"] });
  assert.equal(exists.ok, false);
  assert.match(exists.result.error, /the sequence \/Game\/Shots\/S010 is already in the project; --replace deletes it and builds it again/);
  assert.deepEqual(exists.seen.deleted, []);
  const replaced = standIn("unreal", unrealJob(ACCEPTANCE, { replace: true }), { assets: ["/Game/Shots/S010"] });
  assert.deepEqual([replaced.ok, replaced.seen.deleted, replaced.result.created.replaced], [true, ["/Game/Shots/S010"], true]);
  // with the editor open the level is left as it is: no map is loaded and none is saved
  const open = standIn("unreal", unrealJob(ACCEPTANCE, { binding: "possessable", route: "editor", saveMap: false }), { level: ["ShotCam"], ...SERVED });
  assert.deepEqual([open.ok, open.seen.loaded, open.seen.mapSaved], [true, [], 0]);
  assert.match(open.result.warnings.join("\n"), /the map was not saved: save the map before rendering from the command line/);
  assert.match(standIn("unreal", unrealJob(ACCEPTANCE), { version: "5.7.1-0", ...SERVED }).result.warnings.join("\n"), /this is Unreal 5\.7\.1-0; the calls this script makes were measured on 5\.8\.3/);
});

test("the calls no probe ran: refused by the stand-in, each is named in the result's warnings and nothing is skipped in silence", { skip: noPython }, () => {
  const job = unrealJob(ACCEPTANCE);
  const strict = standIn("unreal", job);
  assert.equal(strict.ok, true, strict.error);
  assert.deepEqual([...new Set(strict.unmeasured)].sort(), ["get_arrive_tangent_weight", "get_engine_version", "get_playback_start"], "the three reads the script reaches for (the end of the range is read after its start)");
  const said = strict.result.warnings.join("\n");
  assert.match(said, /the engine version \(SystemLibrary\.get_engine_version\) could not be read \(AttributeError: [^)]*\), so the check against the measured build was skipped/);
  assert.match(said, /the playback range \(get_playback_start, get_playback_end\) could not be read \(AttributeError: [^)]*\), so the check that the sequence plays the move's frames was skipped/);
  assert.match(said, /get_arrive_tangent_weight could not be read \(AttributeError: [^)]*\), so the stored arrive weights are not in the result/);
  assert.equal(strict.result.warnings.length, 3, "one warning a call, not one a key");
  assert.deepEqual([strict.result.version, "playback" in strict.result.readback, strict.result.readback.keys["Location.X"][1].arriveWeight, strict.result.readback.samples.length], ["unknown", false, null, 97]);
  assert.equal(strict.result.readback.keys["Location.X"][0].leaveWeight > 0, true, "the measured reads still came back");
  // served, the same job reads all three and warns of nothing
  const served = standIn("unreal", job, SERVED);
  assert.deepEqual([served.unmeasured, served.result.warnings, served.result.version.startsWith("5.8.3"), served.result.readback.playback], [[], [], true, { start: 0, end: 97 }]);
  assert.ok(served.result.readback.keys["Location.X"][1].arriveWeight > 0);
});

test("with the editor open: a possessable asks for no world and starts no sequence player to build it; a spawnable does both and says it is a first run", { skip: noPython }, () => {
  const possess = standIn("unreal", unrealJob(ACCEPTANCE, { binding: "possessable", route: "editor", saveMap: false }, ["apply"]), { level: ["ShotCam"], ...SERVED });
  assert.deepEqual([possess.ok, possess.seen.worlds, possess.seen.players, possess.seen.loaded], [true, 0, 0, []], "the binding measured in an open editor makes no call measured only with the editor closed");
  const spawn = standIn("unreal", unrealJob(ACCEPTANCE, { route: "editor", saveMap: false }, ["apply"]), SERVED);
  assert.deepEqual([spawn.ok, spawn.seen.worlds, spawn.seen.players], [true, 1, 1]);
  assert.match(spawn.result.warnings.join("\n"), /the spawnable was built through a sequence player in an open editor, which was measured only with the editor closed/);
  assert.doesNotMatch(standIn("unreal", unrealJob(ACCEPTANCE, {}, ["apply"]), SERVED).result.warnings.join("\n"), /sequence player/, "closed, it is the measured path");
});

test("a bezier followed by a linear segment on the Unreal side: the middle key keeps its arrive weight and turns linear, and the result carries the warning", { skip: noPython }, () => {
  const mixed = withChannels({ focal: { keys: [{ t: 0, v: 35, out: { bezier: [0.42, 0, 0.58, 1] } }, { t: 2, v: 50, out: "linear" }, { t: 4, v: 35 }] } });
  const job = unrealJob(mixed);
  const run = standIn("unreal", job, SERVED);
  assert.equal(run.ok, true, run.error);
  const [first, middle, last] = run.seen.channels.CurrentFocalLength;
  const want = job.native.floats[0].keys;
  // [frame, sub, value, added as, interpolation, weight mode, arrive tangent, arrive weight, leave tangent, leave weight]
  assert.deepEqual([first[3], first[4], first[5]], ["<MovieSceneKeyInterpolation.BREAK: 0>", "<RichCurveInterpMode.RCIM_CUBIC: 0>", "<RichCurveTangentWeightMode.RCTWM_WEIGHTED_LEAVE: 0>"]);
  assert.deepEqual([middle[0], middle[2], middle[3], middle[4], middle[5], middle[7], middle[9]],
    [48, 50, "<MovieSceneKeyInterpolation.BREAK: 0>", "<RichCurveInterpMode.RCIM_LINEAR: 0>", "<RichCurveTangentWeightMode.RCTWM_WEIGHTED_ARRIVE: 0>", want[1].arrive.weight, 0]);
  assert.ok(middle[7] > 0, "the arrive side of the bezier is kept on the key that starts the linear segment");
  assert.deepEqual([last[3], last[4], last[5]], ["<MovieSceneKeyInterpolation.LINEAR: 0>", "<RichCurveInterpMode.RCIM_LINEAR: 0>", "<RichCurveTangentWeightMode.RCTWM_WEIGHTED_NONE: 0>"]);
  assert.match(run.result.warnings.join("\n"), /CurrentFocalLength: the key at 2 s ends a bezier and starts a linear segment, which was not measured in Unreal/);
  assert.deepEqual(run.result.readback.keys.CurrentFocalLength.map((k) => [k.frame, k.interp, k.weightMode]), [[0, "RCIM_CUBIC", "RCTWM_WEIGHTED_LEAVE"], [48, "RCIM_LINEAR", "RCTWM_WEIGHTED_ARRIVE"], [96, "RCIM_LINEAR", "RCTWM_WEIGHTED_NONE"]]);
});

test("the Unreal script decodes percent-encoded paths, runs once per job from the command line, and sets a render up in its own queue", { skip: noPython }, () => {
  const job = unrealJob(ACCEPTANCE);
  const first = standIn("unreal", job);
  // the same job and result paths, as the engine hands them over: the script's path, then percent-encoded arguments
  const argv = (dir) => [PY.unreal, "--job", native.percentEncode(path.join(dir, "the job.json")), "--result", native.percentEncode(path.join(dir, "the result.json"))];
  const encoded = standIn("unreal", job, { argv: ["placeholder"] });
  assert.match(encoded.stdout, /^FRESH false$/m, "arguments that do not start with this script are someone else's");
  const viaArgv = (() => { const dir = tempDir("cam-argv-"); write(dir, "the job.json", JSON.stringify(job));
    const harness = write(dir, "harness.py", HARNESS);
    const run = (extra) => spawnSync(python, ["-I", "-B", harness, "unreal", PY.unreal, "unused", "unused", JSON.stringify({ argv: argv(dir), ...SERVED, ...extra })], { encoding: "utf8" }).stdout;
    const one = run({}); const two = run({});
    return { one, two, result: JSON.parse(read(path.join(dir, "the result.json"))) }; })();
  assert.match(viaArgv.one, /^FRESH true$/m);
  assert.equal(viaArgv.result.ok, true, "a path with a space arrived whole through %20");
  assert.match(viaArgv.two, /^FRESH false$/m, "a job whose result is already there is not run a second time by arguments an open editor still holds");
  assert.equal(first.ok, true);
  const asText = standIn("unreal", job, { args: JSON.stringify({ job: first.jobFile, result: path.join(first.dir, "again.json") }) });
  assert.equal(asText.ok, true, "run(args) also takes the JSON text a tool may pass through");
  assert.equal(JSON.parse(read(path.join(first.dir, "again.json"))).ok, true);

  const render = (mode, quality = "preview") => ({ quality, out: first.dir, name: "candidate", size: [640, 360], settings: { ...native.renderSettings("unreal", quality, { mode, deterministic: true }), preset: "/Game/Shots/PLR_s010_candidate_preview" } });
  const preset = standIn("unreal", unrealJob(ACCEPTANCE, {}, ["render"], render("preset")));
  assert.equal(preset.ok, true, preset.error);
  assert.deepEqual([preset.result.render.mode, preset.result.render.preset, preset.seen.queue, preset.seen.presets], ["preset", "/Game/Shots/PLR_s010_candidate_preview", [1, 0], 1]);
  const queued = standIn("unreal", unrealJob(ACCEPTANCE, { route: "editor" }, ["render"], render("queue")));
  assert.deepEqual([queued.ok, queued.result.render.rendering, queued.seen.queue], [true, true, [1, 1]], "the render starts in a queue object of the script's own");
  const status = standIn("unreal", unrealJob(ACCEPTANCE, { route: "editor" }, ["render"], render("status")));
  assert.deepEqual([status.ok, status.result.render.mode, status.seen.queue[0], status.result.render.files.includes("the job.json")], [true, "status", 0, true]);
  assert.match(standIn("unreal", { ...job, schema: 2 }).result.error, /this script reads schema 1 jobs for unreal/);
});

// ---- the sources -----------------------------------------------------------------------------

test("the sources hold no call that ends the process, no shell, and the conversion file touches no file or clock", () => {
  const exitCall = ["process", "exit("].join(".");
  for (const file of SOURCES) {
    const text = read(file);
    assert.equal(text.includes(exitCall), false, `${path.basename(file)} must set an exit code and let Node unwind`);
    assert.equal(/shell:\s*true|\bexecSync\b|\bexecFile|[^.\w]exec\(/.test(text), false, `${path.basename(file)} starts a tool from an argument array, never through a shell`);
    assert.equal(/[\u2013\u2014]/.test(text), false, `${path.basename(file)} has no dash characters`);
  }
  const pure = read(SOURCES[0]);
  for (const banned of ["node:fs", "node:child_process", "Date.now", "new Date", "Math.random", "performance.now", "process.env"]) {
    assert.equal(pure.includes(banned), false, `camera-native.mjs is pure: no ${banned}`);
  }
  assert.deepEqual(Object.keys(dcc.SCRIPTS).map((k) => path.relative(DESIGN, dcc.SCRIPTS[k]).split(path.sep).join("/")), ["scripts/dcc/camera_blender.py", "scripts/dcc/camera_unreal.py"]);
  assert.ok(Object.values(dcc.SCRIPTS).every((f) => fs.existsSync(f)), "the scripts run from the plugin by path");
});
