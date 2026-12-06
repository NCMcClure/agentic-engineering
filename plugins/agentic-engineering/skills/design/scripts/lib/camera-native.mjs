// A neutral camera move as Blender and Unreal store it, and each tool's
// read-back as neutral values again. Every tool-native number is computed
// here: frames, ticks, tangents, weights, handles, the rotation form. The two
// Python scripts under scripts/dcc/ only apply what a job says and read values
// back, so the conversions can be checked with neither tool installed. Pure:
// no I/O, no clock. The calls and formulas here were measured on Unreal 5.8.3
// and Blender 5.2.2 LTS by two probes (routes/video/references/dcc-unreal.md
// and dcc-blender.md are the reader's copies). The two shipped scripts
// themselves have not yet run inside their tools.
import { CHANNELS, basis, compileRigs, evaluate, expandEasing, frameCount, sample, validateMove } from "./camera.mjs";

export const JOB_SCHEMA = 1;
/** The one stdout line each script prints: the marker, a space, the result as JSON. */
export const MARKER = "CAMERA_RESULT";
export const TOOLS = Object.freeze(["blender", "unreal"]);
export const ACTIONS = Object.freeze(["apply", "readback", "render"]);
export const BINDINGS = Object.freeze(["spawnable", "possessable"]);
/** The builds the conversions, and the calls both scripts make, were measured on. */
export const MEASURED_ON = Object.freeze({ blender: "5.2.2 LTS", unreal: "5.8.3" });
/**
 * What a read-back may differ by at least: above the largest error either probe measured on the acceptance move,
 * a small move near the origin (6 m, 8 degrees, 50 mm).
 */
export const TOLERANCE = Object.freeze({ position: 1e-5, angle: 1e-4, focal: 1e-3, focus: 1e-5, aperture: 1e-6 });
// Both tools hold these values in 32-bit floats (Blender every one of them and its matrices; Unreal the lens
// channels, with focus in centimetres), so a correct apply comes back rounded to the nearest float: an error of
// up to half a step, and a step is 2^-23 of the value. A bezier evaluated in floats and a parent's matrix
// multiplied through cost a few steps more. So the tolerance grows with the channel's size: eight steps of the
// largest magnitude the channel reaches, which passes the absolute value only past about 10 m, 100 degrees,
// 1000 mm. An absolute tolerance alone, sized on the small move, fails a correct apply 5 km out.
const F32_STEP = 2 ** -23;
const F32_STEPS = 8;
const TOLERANCE_OF = { x: "position", y: "position", z: "position", yaw: "angle", pitch: "angle", roll: "angle", focal: "focal", focus: "focus", aperture: "aperture" };
const UNIT_OF = { x: "m", y: "m", z: "m", yaw: "deg", pitch: "deg", roll: "deg", focal: "mm", focus: "m", aperture: "f-stop" };

/** The tolerance for a channel whose values reach `magnitude`: the larger of the absolute one and eight single-precision steps of that size. */
export function toleranceFor(channel, magnitude = 0, tolerance = TOLERANCE) {
  return Math.max(tolerance[TOLERANCE_OF[channel]], F32_STEPS * F32_STEP * Math.abs(magnitude));
}

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// a frame or a time read off a product of fractions, without the last bits of rounding (and never -0)
const tidy = (v) => Math.round(v * 1e9) / 1e9 + 0;
const plus0 = (v) => v + 0;

/** A move ready to convert: sound, with its rigs compiled to sampled channels. Throws naming every problem. */
function prepared(move) {
  const problems = validateMove(move);
  if (problems.length) throw new Error(`the move is unsound: ${problems.join("; ")}`);
  return compileRigs(move);
}

/**
 * A channel as a list of keys [{ t, v, out }], `out` canonical ("hold", "linear" or { bezier }): a number is one
 * key at t = 0, sampled values are linear keys one step apart.
 */
export function keysOf(channel) {
  if (isNum(channel)) return [{ t: 0, v: channel, out: "linear" }];
  if (isObj(channel) && Array.isArray(channel.keys)) return channel.keys.map((k) => ({ t: k.t, v: k.v, out: expandEasing(k.out) }));
  const { step, v } = channel.samples;
  return v.map((value, i) => ({ t: i * step, v: value, out: "linear" }));
}

/** Whether a channel is zero at every key or sample. */
function isZero(channel) {
  return keysOf(channel).every((k) => k.v === 0);
}

/** The least and greatest value a channel takes over the move, sampled every quarter frame (a bezier may overshoot its keys). */
function extent(move, channel) {
  const step = move.fps[1] / move.fps[0] / 4;
  let lo = Infinity, hi = -Infinity;
  for (let t = 0; t <= move.duration + step / 2; t += step) {
    const v = evaluate(channel, Math.min(t, move.duration));
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/**
 * The keys that end a bezier segment and start a linear or held one: [{ channel, t, before: [t0, t], after:
 * [t, t1], next }]. Unreal keeps a key's interpolation and its arrive tangent on the one key, and this
 * combination was not measured there (the probes keyed a linear segment before a bezier, never after), so the
 * conversion warns about each and verify wants a read-back sample inside both segments beside it.
 */
export function mixedKeys(move) {
  const out = [];
  for (const c of CHANNELS) {
    const ch = move.channels?.[c];
    if (!isObj(ch) || !Array.isArray(ch.keys)) continue;
    const keys = keysOf(ch);
    for (let i = 1; i < keys.length - 1; i++) {
      if (isObj(keys[i - 1].out) && !isObj(keys[i].out)) out.push({ channel: c, t: keys[i].t, before: [keys[i - 1].t, keys[i].t], after: [keys[i].t, keys[i + 1].t], next: keys[i].out });
    }
  }
  return out;
}

// ---- Unreal ----------------------------------------------------------------------------------

/** Unreal's transform channels by name: [channel, neutral channel, factor]. Swapping x and y is what changes the handedness. */
export const UNREAL_TRANSFORM = Object.freeze([
  ["Location.X", "y", 100], ["Location.Y", "x", 100], ["Location.Z", "z", 100],
  ["Rotation.X", "roll", -1], ["Rotation.Y", "pitch", 1], ["Rotation.Z", "yaw", -1],
]);
/** The camera component's float properties: [property path, neutral channel, factor]. */
export const UNREAL_FLOATS = Object.freeze([
  ["CurrentFocalLength", "focal", 1], ["FocusSettings.ManualFocusDistance", "focus", 100], ["CurrentAperture", "aperture", 1],
]);
/** The lens limits a new Cine Camera is given, widened when the move goes past them: a keyed value outside them is clamped. */
const UNREAL_LENS = { focal: [4, 1000], fstop: [1.2, 22] };

/**
 * One neutral channel as Unreal keys. A bezier segment is stored exactly as weighted tangents: the tangent is the
 * handle's slope in value per tick, the weight is the handle's length with its time part in seconds x tick / 60000
 * (measured: not seconds). The key that starts a segment carries the segment's interpolation and its leave side;
 * the key that ends it carries the arrive side.
 */
function unrealKeys(channel, factor, { fps, tick, name, warnings }) {
  const src = keysOf(channel);
  const keys = src.map((k) => {
    const f = tidy(k.t * fps);
    let frame = Math.floor(f + 1e-9), sub = tidy(f - frame);
    if (sub >= 1) { frame += 1; sub = 0; }
    if (sub < 0) sub = 0;
    const exact = k.t * tick, onTick = Math.round(exact);
    if (Math.abs(exact - onTick) > 1e-6) warnings.push(`${name}: the key at ${k.t} s falls between ticks at ${tick} per second; Unreal stores it on tick ${onTick}`);
    return { frame, sub, tick: onTick, value: plus0(k.v * factor), interp: "linear", weightMode: "none", arrive: { tangent: 0, weight: 0 }, leave: { tangent: 0, weight: 0 } };
  });
  const ws = tick / 60000;
  const sides = keys.map(() => ({ leave: false, arrive: false }));
  for (let i = 0; i < src.length; i++) {
    const out = src[i].out, a = keys[i], b = keys[i + 1];
    if (!b) { if (i > 0) a.interp = keys[i - 1].interp; break; }
    if (out === "hold") a.interp = "constant";
    else if (out === "linear") a.interp = "linear";
    else {
      const [x1, y1, x2, y2] = out.bezier;
      const D = src[i + 1].t - src[i].t, V = b.value - a.value;
      const dt0 = x1 * D, dv0 = y1 * V, dt1 = (1 - x2) * D, dv1 = (1 - y2) * V;
      a.interp = "cubic";
      a.leave = { tangent: dt0 > 0 ? plus0(dv0 / dt0 / tick) : 0, weight: Math.hypot(dt0 * ws, dv0) };
      b.arrive = { tangent: dt1 > 0 ? plus0(dv1 / dt1 / tick) : 0, weight: Math.hypot(dt1 * ws, dv1) };
      sides[i].leave = true;
      sides[i + 1].arrive = true;
      if ((dt0 === 0 && dv0 !== 0) || (dt1 === 0 && dv1 !== 0)) {
        warnings.push(`${name}: the segment from ${src[i].t} s has a vertical handle (no time, some value), which a tangent cannot hold; Unreal gets a flat one`);
      }
    }
  }
  keys.forEach((k, i) => { k.weightMode = sides[i].leave && sides[i].arrive ? "both" : sides[i].leave ? "leave" : sides[i].arrive ? "arrive" : "none"; });
  for (let i = 1; i < src.length - 1; i++) {
    if (sides[i].arrive && !sides[i].leave) {
      warnings.push(`${name}: the key at ${src[i].t} s ends a bezier and starts a ${src[i].out === "hold" ? "held" : "linear"} segment, which was not measured in Unreal; verify compares a frame inside both segments, so read its result before rendering`);
    }
  }
  return keys;
}

/**
 * A move as Unreal Sequencer stores it: centimetres, X = 100 y, Y = 100 x, Z = 100 z, Rotation.Z = -yaw,
 * Rotation.Y = pitch, Rotation.X = -roll, focus in centimetres, keys on display frames plus a sub-frame, and a
 * playback end that is exclusive. Yaw is never wrapped. `warnings` says what could not be stored as written.
 */
export function toUnreal(move, { tickResolution = 24000 } = {}) {
  if (!Number.isInteger(tickResolution) || tickResolution <= 0) throw new Error(`tickResolution must be a positive whole number of ticks per second, got ${JSON.stringify(tickResolution)}`);
  const m = prepared(move);
  const fps = m.fps[0] / m.fps[1];
  const warnings = [];
  const perFrame = tickResolution / fps;
  if (Math.abs(perFrame - Math.round(perFrame)) > 1e-9) warnings.push(`${tickResolution} ticks per second is not a whole number of ticks per frame at ${m.fps[0]}/${m.fps[1]} fps, so a frame's key can sit off its frame`);
  const ctx = { fps, tick: tickResolution, warnings };
  const transform = {};
  for (const [name, channel, factor] of UNREAL_TRANSFORM) transform[name] = unrealKeys(m.channels[channel], factor, { ...ctx, name });
  const floats = UNREAL_FLOATS.map(([property, channel, factor]) => ({ property, keys: unrealKeys(m.channels[channel], factor, { ...ctx, name: property }) }));
  const focal = extent(m, m.channels.focal), fstop = extent(m, m.channels.aperture);
  return {
    tool: "unreal",
    displayRate: [...m.fps],
    tickResolution,
    playback: { start: 0, end: frameCount(m) },
    sensor: [...m.sensor],
    lens: {
      focalRange: [Math.min(UNREAL_LENS.focal[0], focal[0]), Math.max(UNREAL_LENS.focal[1], focal[1])],
      fstopRange: [Math.min(UNREAL_LENS.fstop[0], fstop[0]), Math.max(UNREAL_LENS.fstop[1], fstop[1])],
    },
    transform,
    floats,
    warnings,
  };
}

/** The names a read-back sample's values may carry: a float track's channel is unnamed, so its track's name stands in. */
const UNREAL_READ = { focal: ["CurrentFocalLength"], focus: ["ManualFocusDistance", "FocusSettings.ManualFocusDistance"], aperture: ["CurrentAperture"] };

/**
 * Unreal channel values as neutral ones. Takes the values by channel name ({ "Location.X": ..., "Rotation.Z": ...,
 * CurrentFocalLength, ManualFocusDistance, CurrentAperture }) or as { location: [X, Y, Z], rotation: { roll, pitch,
 * yaw }, focal, focus (cm), aperture }, which is what an actor read through a sequence player gives.
 */
export function fromUnreal(values) {
  const v = values ?? {};
  const loc = Array.isArray(v.location) ? v.location : [v["Location.X"], v["Location.Y"], v["Location.Z"]];
  const rot = isObj(v.rotation) ? v.rotation : { roll: v["Rotation.X"], pitch: v["Rotation.Y"], yaw: v["Rotation.Z"] };
  const pick = (short, names) => (isNum(v[short]) ? v[short] : names.map((n) => v[n]).find(isNum));
  const focus = pick("focus", UNREAL_READ.focus);
  const num = (x, f) => (isNum(x) ? plus0(x * f) : NaN);
  return {
    x: num(loc[1], 0.01), y: num(loc[0], 0.01), z: num(loc[2], 0.01),
    yaw: num(rot.yaw, -1), pitch: num(rot.pitch, 1), roll: num(rot.roll, -1),
    focal: num(pick("focal", UNREAL_READ.focal), 1), focus: num(focus, 0.01), aperture: num(pick("aperture", UNREAL_READ.aperture), 1),
  };
}

// ---- Blender ---------------------------------------------------------------------------------

const BLENDER_DATA = Object.freeze([["lens", "focal"], ["dof.focus_distance", "focus"], ["dof.aperture_fstop", "aperture"]]);

/** Blender's whole-number fps and its divisor for a rate: [24000, 1001] is fps 24 with fps_base 1.001. */
export function blenderRate(fps) {
  const rate = fps[0] / fps[1];
  const whole = Math.max(1, Math.round(rate));
  return { fps: whole, fpsBase: tidy(whole / rate) };
}

/**
 * One neutral channel as Blender keys with free handles in frame and value units. `scale` and `offset` map the
 * value (degrees to radians, and the 90 degrees a level camera carries); a handle maps with its key. A channel
 * that never changes is keyed at both ends of the move, so a reader of the file finds it.
 */
function blenderKeys(channel, { scale = 1, offset = 0, toFrame, frameEnd, name, warnings }) {
  const src = keysOf(channel);
  const map = (v) => plus0(v * scale + offset);
  const keys = src.map((k) => {
    const frame = toFrame(k.t), value = map(k.v);
    return { frame, value, interp: "LINEAR", left: [frame, value], right: [frame, value] };
  });
  for (let i = 0; i < src.length - 1; i++) {
    const out = src[i].out, a = keys[i], b = keys[i + 1];
    if (out === "hold") a.interp = "CONSTANT";
    else if (out !== "linear") {
      const [x1, y1, x2, y2] = out.bezier;
      const df = b.frame - a.frame, dv = b.value - a.value;
      a.interp = "BEZIER";
      a.right = [tidy(a.frame + x1 * df), plus0(a.value + y1 * dv)];
      b.left = [tidy(a.frame + x2 * df), plus0(a.value + y2 * dv)];
      if ((x1 === 0 && y1 === 0) || (x2 === 1 && y2 === 1)) {
        warnings.push(`${name}: the segment from ${src[i].t} s has a zero-length handle, which Blender stores a thousandth of a frame out (measured cost: 2.1e-4 mm of focal length on the acceptance move)`);
      }
    }
  }
  if (keys.length === 1 && frameEnd > keys[0].frame) keys.push({ frame: frameEnd, value: keys[0].value, interp: "LINEAR", left: [frameEnd, keys[0].value], right: [frameEnd, keys[0].value] });
  return keys;
}

/**
 * A move as Blender stores it: metres, radians, frame = frameStart + t x fps / fps_base, free bezier handles.
 * Form A, one camera object with rotation_euler (90 deg + pitch, 0, yaw) in mode XYZ, is exact only while roll is
 * zero, so it is used when roll is zero throughout. Otherwise form C: an aim empty in mode YXZ carries
 * (pitch, -roll, yaw) and the location, and the camera is its child at (90 deg, 0, 0), which is exact for any
 * rotation and keeps one curve per neutral channel. `slots` lists what each data-block's action slot holds.
 */
export function toBlender(move, { frameStart = 1 } = {}) {
  if (!isNum(frameStart)) throw new Error(`frameStart must be a number, got ${JSON.stringify(frameStart)}`);
  const m = prepared(move);
  const rate = m.fps[0] / m.fps[1];
  const { fps, fpsBase } = blenderRate(m.fps);
  const warnings = [];
  const toFrame = (t) => tidy(frameStart + t * rate);
  const frameEnd = frameStart + frameCount(m) - 1;
  const ctx = { toFrame, frameEnd, warnings };
  const curve = (path, index, channel, opts = {}) => ({ path, index, keys: blenderKeys(m.channels[channel], { ...ctx, ...opts, name: `${path}[${index}]` }) });
  const flat = (path, index, value) => ({ path, index, keys: blenderKeys(value, { ...ctx, name: `${path}[${index}]` }) });
  const location = [curve("location", 0, "x"), curve("location", 1, "y"), curve("location", 2, "z")];
  const start = sample(m, 0);
  const form = isZero(m.channels.roll) ? "A" : "C";
  const group = "Object Transforms";
  const dataSlot = { on: "data", idType: "CAMERA", group: null, curves: BLENDER_DATA.map(([path, channel]) => curve(path, 0, channel)) };
  let objects, slots;
  if (form === "A") {
    objects = [{ role: "camera", parent: null, rotationMode: "XYZ", location: [start.x, start.y, start.z], rotation: [Math.PI / 2 + start.pitch * D2R, 0, plus0(start.yaw * D2R)] }];
    slots = [
      { on: "camera", idType: "OBJECT", group, curves: [...location,
        curve("rotation_euler", 0, "pitch", { scale: D2R, offset: Math.PI / 2 }), flat("rotation_euler", 1, 0), curve("rotation_euler", 2, "yaw", { scale: D2R })] },
      dataSlot,
    ];
  } else {
    objects = [
      { role: "aim", parent: null, rotationMode: "YXZ", location: [start.x, start.y, start.z], rotation: [plus0(start.pitch * D2R), plus0(-start.roll * D2R), plus0(start.yaw * D2R)] },
      { role: "camera", parent: "aim", rotationMode: "XYZ", location: [0, 0, 0], rotation: [Math.PI / 2, 0, 0] },
    ];
    slots = [
      { on: "aim", idType: "OBJECT", group, curves: [...location,
        curve("rotation_euler", 0, "pitch", { scale: D2R }), curve("rotation_euler", 1, "roll", { scale: -D2R }), curve("rotation_euler", 2, "yaw", { scale: D2R })] },
      dataSlot,
    ];
  }
  return { tool: "blender", fps, fpsBase, frameStart, frameEnd, sensor: [...m.sensor], form, objects, slots, warnings: [...new Set(warnings)] };
}

/** The 4 x 4 world matrix (rows) of a Blender camera holding neutral values: Rz(yaw) Rx(pitch) Ry(-roll) Rx(90 deg), and the position. */
export function toBlenderMatrix({ x, y, z, yaw, pitch, roll }) {
  const b = basis(yaw, pitch, roll);
  // a Blender camera looks along its own -Z with +Y up: its columns are right, up, and the reverse of forward
  const cols = [b.right, b.up, b.forward.map((c) => -c), [x, y, z]];
  return [0, 1, 2].map((r) => cols.map((c) => c[r])).concat([[0, 0, 0, 1]]);
}

/**
 * A Blender camera's evaluated world matrix (rows, 3 x 4 or 4 x 4) as neutral values, with the lens values
 * beside it ({ lens, focus, fstop }). Yaw and roll come back within -180..180: a matrix cannot say how many
 * turns were keyed.
 */
export function fromBlenderMatrix(matrix, { lens = NaN, focus = NaN, fstop = NaN } = {}) {
  const col = (c) => [matrix[0][c], matrix[1][c], matrix[2][c]];
  const right = col(0), forward = col(2).map((c) => -c);
  const yaw = Math.atan2(-forward[0], forward[1]) * R2D;
  const pitch = Math.asin(Math.max(-1, Math.min(1, forward[2]))) * R2D;
  const level = basis(yaw, pitch, 0);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const roll = Math.atan2(dot(right, level.up), dot(right, level.right)) * R2D;
  const [x, y, z] = col(3);
  return { x, y, z, yaw: plus0(yaw), pitch: plus0(pitch), roll: plus0(roll), focal: lens, focus, aperture: fstop };
}

// ---- jobs and results ------------------------------------------------------------------------

/** The frames a script reads back: every frame of the move, in the tool's own numbering. */
export function readbackFrames(native) {
  if (native.tool === "unreal") return Array.from({ length: native.playback.end - native.playback.start }, (_, i) => native.playback.start + i);
  return Array.from({ length: native.frameEnd - native.frameStart + 1 }, (_, i) => native.frameStart + i);
}

const CONTENT_PATH = /^\/[A-Za-z0-9_]+(?:\/[A-Za-z0-9_]+)+$/;
const OBJECT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** The problems with a job's target, each one sentence. Unreal content paths are /Game/Folder/Name: letters, digits and underscores. */
export function targetProblems(tool, target) {
  const problems = [];
  const name = (field, what) => { if (typeof target?.[field] !== "string" || !OBJECT_NAME.test(target[field])) problems.push(`${what} must be one word of letters, digits, '_', '-' and '.', got ${JSON.stringify(target?.[field])}`); };
  if (tool === "blender") {
    name("scene", "the scene's name (--scene)");
    name("camera", "the camera's name (--camera)");
  } else if (tool === "unreal") {
    if (typeof target?.camera !== "string" || !/^[A-Za-z0-9_]+$/.test(target.camera)) problems.push(`the camera's name (--camera) must be letters, digits and '_', got ${JSON.stringify(target?.camera)}`);
    for (const [field, flag] of [["sequence", "--sequence"], ["map", "--map"]]) {
      if (typeof target?.[field] !== "string" || !CONTENT_PATH.test(target[field])) problems.push(`${flag} must be a content path such as /Game/Shots/${field === "map" ? "Stage" : "S010"}, got ${JSON.stringify(target?.[field])}`);
    }
    if (!BINDINGS.includes(target?.binding)) problems.push(`--binding must be ${BINDINGS.join(" or ")}, got ${JSON.stringify(target?.binding)}`);
  } else problems.push(`--tool must be ${TOOLS.join(" or ")}, got ${JSON.stringify(tool)}`);
  return problems;
}

/**
 * The job a script is handed: what to do, on what, and every native value. `move` is { id, sha256 } so a result
 * can be matched to the move it was made from. Throws naming the problems of an unsound job.
 */
export function buildJob({ tool, actions, target, move, native = null, render = null }) {
  const problems = targetProblems(tool, target);
  if (!Array.isArray(actions) || !actions.length || actions.some((a) => !ACTIONS.includes(a))) problems.push(`action must list one or more of ${ACTIONS.join(", ")}`);
  if (!isObj(move) || typeof move.id !== "string" || typeof move.sha256 !== "string") problems.push("move must be { id, sha256 }");
  if ((actions ?? []).some((a) => a !== "render") && (!isObj(native) || native.tool !== tool)) problems.push(`apply and readback need the move converted for ${tool}`);
  if ((actions ?? []).includes("render") && !isObj(render)) problems.push("render needs { quality, out, name, size, settings }");
  if (problems.length) throw new Error(`the job is unsound: ${problems.join("; ")}`);
  return {
    schema: JOB_SCHEMA, tool, action: [...actions], target: { ...target }, move: { id: move.id, sha256: move.sha256 }, native,
    readback: { frames: native ? readbackFrames(native) : [] },
    render,
  };
}

/** A path with every character outside letters, digits and `-._~/:` percent-encoded as UTF-8, and `\` written `/`. */
export function percentEncode(file) {
  let out = "";
  for (const byte of Buffer.from(String(file).replaceAll("\\", "/"), "utf8")) {
    const ch = String.fromCharCode(byte);
    out += /[A-Za-z0-9\-._~/:]/.test(ch) ? ch : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

/**
 * Blender's arguments, for an argument array and no shell. The exit-code flag and the .blend both come before
 * --python: after it the flag is too late and the script runs on the empty start-up scene. `blend` is left out
 * for a file that does not exist yet (the script then saves the new scene there).
 */
export function blenderArgv({ blend = null, script, job, result }) {
  return ["--background", "--factory-startup", ...(blend ? [blend] : []), "--python-exit-code", "1", "--python", script, "--", "--job", job, "--result", result];
}

/**
 * The closed-editor arguments that run the Unreal script: one array element holds the script and its arguments.
 * The script's path may hold a space; an argument may not (the engine splits on spaces with no quote handling),
 * so both paths are percent-encoded and the script decodes them. No content path and no JSON goes on this line.
 */
export function unrealScriptArgv({ uproject, script, job, result }) {
  return [uproject, "-run=pythonscript", `-script=${String(script).replaceAll("\\", "/")} --job ${percentEncode(job)} --result ${percentEncode(result)}`,
    "-unattended", "-nosplash", "-nullrdr", "-stdout", "-FullStdOutLogOutput"];
}

/** The command-line render of a sequence through a saved render preset: exit 0 is rendered, 3 a sequence that does not exist. */
export function unrealRenderArgv({ uproject, map, sequence, preset, size }) {
  for (const [what, p] of [["map", map], ["sequence", sequence], ["preset", preset]]) {
    if (typeof p !== "string" || !CONTENT_PATH.test(p)) throw new Error(`the ${what} must be a content path such as /Game/Shots/Name, got ${JSON.stringify(p)}`);
  }
  return [uproject, map, "-game", `-LevelSequence=${sequence}`, `-MoviePipelineConfig=${preset}`, "-windowed", `-ResX=${size[0]}`, `-ResY=${size[1]}`,
    "-RenderOffscreen", "-Unattended", "-NoSplash", "-nosound", "-stdout", "-FullStdOutLogOutput"];
}

/** What an agent passes to an MCP tool that runs an editor Python file: the file, and the two paths as the script's `run(args)` takes them. */
export function mcpCall({ script, job, result }) {
  const args = { job: String(job).replaceAll("\\", "/"), result: String(result).replaceAll("\\", "/") };
  return { file_path: String(script).replaceAll("\\", "/"), args, args_json: JSON.stringify(args) };
}

/** The result a script printed on its marker line, or null. An engine prefixes the line with its log category. */
export function parseMarker(stdout) {
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const at = line.indexOf(`${MARKER} `);
    if (at === -1) continue;
    try { return JSON.parse(line.slice(at + MARKER.length + 1)); } catch { /* cut short: the file is the truth */ }
  }
  return null;
}

/**
 * Whether a run did what it was asked, from the result file alone. No file is a failure whatever the exit code;
 * a file that says ok is a pass whatever the exit code (Unreal's commandlet returned 1 on success and does not
 * pass a script's own code on). `resultText` is the file's text, or null when there is none.
 */
export function judgeRun({ tool, status, resultText, expect = null }) {
  const warnings = [];
  if (resultText === null || resultText === undefined) {
    return { ok: false, result: null, warnings, problems: [`${tool} wrote no result file (exit ${status}), so nothing is known to have been done: the result file is the only proof a run finished`] };
  }
  let result;
  try { result = JSON.parse(resultText); } catch (e) { return { ok: false, result: null, warnings, problems: [`${tool}'s result file is not JSON: ${e.message}`] }; }
  if (!isObj(result)) return { ok: false, result: null, warnings, problems: [`${tool}'s result file does not hold an object`] };
  const problems = [];
  if (result.schema !== JOB_SCHEMA) problems.push(`the result is schema ${JSON.stringify(result.schema)}, and this command reads schema ${JOB_SCHEMA}`);
  if (result.tool !== tool) problems.push(`the result is from ${JSON.stringify(result.tool)}, not ${tool}`);
  if (expect && result.move?.sha256 !== expect.sha256) problems.push("the result was made from a different move than the one the job names");
  if (result.ok !== true) problems.push(`${tool} reported a failure: ${result.error || "no error text"}`);
  if (tool === "blender" && status !== 0 && result.ok === true) warnings.push(`Blender exited ${status} after writing a result that says ok`);
  for (const w of Array.isArray(result.warnings) ? result.warnings : []) warnings.push(String(w));
  return { ok: problems.length === 0, result, warnings, problems };
}

const wrap180 = (d) => d - 360 * Math.round(d / 360);
const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * R2D;

/**
 * Compare a result's read-back with the move: every sample against sample(move, t), within the tolerances.
 * Unreal's samples are channel values, so yaw is compared unwrapped; Blender's are world matrices, so yaw and
 * roll are compared modulo a turn (and by view and up vectors when the camera looks nearly straight up or down).
 * An Unreal result is also held to its playback range, its camera cut, and what a sequence player resolved.
 * Returns { ok, checked, worst: { channel: { error, tolerance, unit, t, frame } }, problems }.
 */
export function verify(move, result, { tolerance = TOLERANCE } = {}) {
  const problems = [];
  if (!isObj(result)) return { ok: false, checked: 0, worst: {}, problems: ["there is no result to verify"] };
  if (result.ok !== true) problems.push(`the tool reported a failure: ${result.error || "no error text"}`);
  const tool = result.tool;
  if (!TOOLS.includes(tool)) return { ok: false, checked: 0, worst: {}, problems: [...problems, `the result names no tool this command knows (${JSON.stringify(tool)})`] };
  const m = prepared(move);
  const rate = m.fps[0] / m.fps[1];
  const rb = isObj(result.readback) ? result.readback : {};
  const samples = Array.isArray(rb.samples) ? rb.samples : [];
  if (!samples.length) problems.push("the result holds no read-back samples, so the move was not checked");
  const frameStart = tool === "blender" ? (isNum(rb.frameStart) ? rb.frameStart : 1) : 0;
  // each channel's tolerance, sized to the largest value it reaches over the move
  const tol = Object.fromEntries(CHANNELS.map((c) => [c, toleranceFor(c, Math.max(...extent(m, m.channels[c]).map(Math.abs)), tolerance)]));
  const seen = []; // the times of the read-back samples, for the segments that must hold one
  const worst = {};
  const note = (channel, error, tol, unit, t, frame, got, want) => {
    if (!(error <= (worst[channel]?.error ?? -1))) worst[channel] = { error, tolerance: tol, unit, t, frame, got, want };
  };
  const compare = (got, t, frame, { wrapped }) => {
    const want = sample(m, t);
    const steep = wrapped && Math.abs(want.pitch) > 89;
    for (const c of CHANNELS) {
      if (steep && c !== "x" && c !== "y" && c !== "z" && TOLERANCE_OF[c] === "angle") continue;
      let error = got[c] - want[c];
      if (wrapped && (c === "yaw" || c === "roll")) error = wrap180(error);
      note(c, Number.isNaN(error) ? Infinity : Math.abs(error), tol[c], UNIT_OF[c], t, frame, got[c], want[c]);
    }
    if (steep) {
      const g = basis(got.yaw, got.pitch, got.roll), w = basis(want.yaw, want.pitch, want.roll);
      note("view", angleBetween(g.forward, w.forward), tolerance.angle, "deg", t, frame, null, null);
      note("up", angleBetween(g.up, w.up), tolerance.angle, "deg", t, frame, null, null);
    }
  };
  for (const s of samples) {
    if (!isObj(s) || !isNum(s.frame)) { problems.push("a read-back sample has no frame number"); continue; }
    const t = (s.frame - frameStart) / rate;
    seen.push(t);
    if (tool === "unreal") compare(fromUnreal(s.values), t, s.frame, { wrapped: false });
    else compare(fromBlenderMatrix(s.matrix, s), t, s.frame, { wrapped: true });
  }
  if (tool === "unreal" && samples.length) {
    // a sample that sits on a key reads right whatever the curve between keys is, so each unmeasured key needs one inside both segments
    const inside = ([a, b]) => seen.some((t) => t > a + 1e-9 && t < b - 1e-9);
    for (const k of mixedKeys(m)) {
      const missing = [[k.before, `the segment from ${tidy(k.before[0])} to ${tidy(k.before[1])} s`], [k.after, `the one from ${tidy(k.after[0])} to ${tidy(k.after[1])} s`]].filter(([span]) => !inside(span)).map(([, say]) => say);
      if (missing.length) problems.push(`${k.channel}: the key at ${tidy(k.t)} s ends a bezier and starts a ${k.next === "hold" ? "held" : "linear"} segment, and no read-back sample lies inside ${missing.join(" or ").replace(/^the one/, "the segment")}, so its curve was not checked`);
    }
  }
  if (tool === "unreal") {
    const end = frameCount(m);
    if (isObj(rb.playback) && (rb.playback.start !== 0 || rb.playback.end !== end)) problems.push(`the sequence plays ${rb.playback.start} to ${rb.playback.end} (end exclusive), and the move needs 0 to ${end}`);
    if (Array.isArray(rb.cut)) {
      const camera = result.created?.camera ?? rb.camera;
      if (!rb.cut.some((c) => Array.isArray(c) && c[0] <= 0 && c[1] >= end && (camera === undefined || c[2] === camera))) {
        problems.push(`no camera cut section holds this camera over frames 0 to ${end}: the render would not look through it`);
      }
    }
    if (isObj(rb.player)) {
      if (rb.player.resolved === 0) problems.push("the sequence's camera binding resolves to no actor in the map, so a render would show the default view and still exit 0: rebuild the sequence against the camera that is in the map");
      for (const s of Array.isArray(rb.player.samples) ? rb.player.samples : []) {
        if (isObj(s) && isNum(s.frame)) compare(fromUnreal(s), s.frame / rate, s.frame, { wrapped: true });
      }
    }
  }
  for (const [channel, w] of Object.entries(worst)) {
    if (w.error > w.tolerance) {
      problems.push(`${channel} is off by ${w.error === Infinity ? "a missing value" : `${w.error.toExponential(2)} ${w.unit}`} at ${tidy(w.t)} s (frame ${w.frame})`
        + `${isNum(w.got) ? `: read ${w.got}, the move says ${w.want}` : ""}; the tolerance is ${Number(w.tolerance.toPrecision(3))} ${w.unit}`);
    }
  }
  return { ok: problems.length === 0, checked: samples.length, worst, problems };
}

/**
 * What a render is pinned to, per tool and quality: every setting that changes the picture is in the job, never
 * left to a file's defaults. `platform` is the caller's (this file reads no environment): it picks Cycles' GPU type.
 */
export function renderSettings(tool, quality, { deterministic = false, dof = false, motionBlur = false, engine = null, samples = null, device = null, mode = null, platform = null } = {}) {
  if (!["preview", "final"].includes(quality)) throw new Error(`--quality must be preview or final, got ${JSON.stringify(quality)}`);
  if (tool === "blender") {
    const chosen = { workbench: "BLENDER_WORKBENCH", eevee: "BLENDER_EEVEE", cycles: "CYCLES" }[engine ?? ""] ?? null;
    if (engine && !chosen) throw new Error(`--engine must be workbench, eevee or cycles, got ${JSON.stringify(engine)}`);
    // Workbench draws neither depth of field nor motion blur, so a shot that needs either previews in EEVEE at one sample
    const eng = chosen ?? (quality === "preview" ? (dof || motionBlur ? "BLENDER_EEVEE" : "BLENDER_WORKBENCH") : "BLENDER_EEVEE");
    const s = { engine: eng, video: quality === "preview", motionBlur: Boolean(motionBlur), shutter: 0.5 };
    if (s.video) Object.assign(s, { container: "MPEG4", codec: "H264", crf: "MEDIUM", preset: "GOOD" });
    if (eng === "BLENDER_EEVEE") { s.samples = samples ?? (quality === "preview" ? 1 : 64); if (motionBlur) s.eeveeSteps = 4; }
    if (eng === "CYCLES") {
      const dev = deterministic ? "CPU" : (device ?? "CPU").toUpperCase();
      if (!["CPU", "GPU"].includes(dev)) throw new Error(`--device must be cpu or gpu, got ${JSON.stringify(device)}`);
      Object.assign(s, { samples: samples ?? (quality === "preview" ? 4 : 128), device: dev, seed: 0, animatedSeed: false, adaptive: false, denoise: false });
      // the GPU back end by platform: OptiX is what the probe rendered with (CUDA was measured too); a macOS build has neither, only Metal, which no probe ran
      if (dev === "GPU") s.gpuType = platform === "darwin" ? "METAL" : "OPTIX";
    }
    // measured: Workbench, EEVEE and Cycles on the CPU repeat bit for bit; Cycles on a GPU differs by a level or two
    s.repeats = eng === "CYCLES" && s.device === "GPU" ? "within 2 levels of 255" : "bit for bit";
    return s;
  }
  if (tool === "unreal") {
    const s = { mode: mode ?? "preset", output: quality === "preview" ? "mp4" : "png", spatialSamples: quality === "preview" ? 1 : 4, temporalSamples: quality === "preview" ? 1 : 8, consoleVariables: {} };
    // measured: with Lumen off two runs are identical; with it on they differ by up to 5 levels of 255
    if (deterministic) s.consoleVariables = { "r.Lumen.DiffuseIndirect.Allow": 0, "r.Lumen.Reflections.Allow": 0 };
    s.repeats = deterministic ? "bit for bit (Lumen off)" : "within 5 levels of 255 (Lumen)";
    return s;
  }
  throw new Error(`--tool must be ${TOOLS.join(" or ")}, got ${JSON.stringify(tool)}`);
}
