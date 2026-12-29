// The neutral camera-move format (schema 1): what a move is, how a channel is
// read at a time, where the camera points, where a world point lands in the
// frame, how rigs compile to plain sampled channels, and how a parametric
// recipe resolves to a move. Pure functions of their inputs: no I/O, no clock,
// no Math.random, so every number here is the same on every machine and the
// Blender and Unreal templates can be checked against it with neither installed.
//
// Convention: right-handed, Z up, metres, degrees, seconds from 0. At zero
// rotation the camera looks along +Y with +Z up and +X to its right. World
// rotation R = Rz(yaw) . Rx(pitch) . Ry(-roll); its columns are right, forward, up.
// routes/video/references/camera-format.md is the reader's copy of this contract.

/** The channels of a move, in the order a sample lists them. */
export const CHANNELS = Object.freeze(["x", "y", "z", "yaw", "pitch", "roll", "focal", "focus", "aperture"]);

/** Easing names. `hold` and `linear` are interpolation kinds; the rest are cubic bezier control points [x1, y1, x2, y2]. */
export const EASINGS = Object.freeze({
  hold: "hold",
  linear: "linear",
  "ease-in": Object.freeze([0.42, 0, 1, 1]),
  "ease-out": Object.freeze([0, 0, 0.58, 1]),
  "ease-in-out": Object.freeze([0.42, 0, 0.58, 1]),
  soft: Object.freeze([0.37, 0, 0.63, 1]),
  "s-curve": Object.freeze([0.7, 0, 0.3, 1]),
  "expo-in": Object.freeze([0.7, 0, 0.84, 0]),
  "expo-out": Object.freeze([0.16, 1, 0.3, 1]),
  "expo-in-out": Object.freeze([0.87, 0, 0.13, 1]),
  overshoot: Object.freeze([0.34, 1.56, 0.64, 1]),
  anticipate: Object.freeze([0.36, 0, 0.66, -0.56]),
  whip: Object.freeze([0.9, 0, 0.1, 1]),
});

/** The rig types a move may carry, and the forms a recipe layer may name. */
export const RIG_TYPES = Object.freeze(["orbit", "path", "crane", "follow", "lookAt", "handheld"]);
export const LAYER_FORMS = Object.freeze(["static", "translate", "rotate", "zoom", "focus", "dollyZoom", "settle", ...RIG_TYPES]);

/** What a recipe resolves against when the caller gives nothing. */
export const DEFAULT_SUBJECT = Object.freeze({ position: Object.freeze([0, 0, 1.5]), width: 0.5 });
export const DEFAULT_SENSOR = Object.freeze([36, 20.25]);
export const DEFAULT_START = Object.freeze({ distance: 4, azimuth: 0, elevation: 0 });
export const DEFAULT_LENS = Object.freeze({ focal: 35, aperture: 4 });

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const EPS = 1e-9;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPoint = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isRef = (v) => isObj(v) && Object.keys(v).length === 1 && typeof v.param === "string";
const clamp01 = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u);
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const fmt = (v) => JSON.stringify(v);

// ---- easing and channels ---------------------------------------------------------------------

/**
 * An easing name, or an `out` value, in canonical form: "hold", "linear", or { bezier: [x1, y1, x2, y2] }.
 * Returns null for an unknown name or a malformed value. No `out` at all is "linear".
 */
export function expandEasing(name) {
  if (name === undefined) return "linear";
  if (typeof name === "string") {
    if (!Object.hasOwn(EASINGS, name)) return null;
    const e = EASINGS[name];
    return typeof e === "string" ? e : { bezier: [...e] };
  }
  if (isObj(name) && Array.isArray(name.bezier) && name.bezier.length === 4 && name.bezier.every(isNum)) return { bezier: [...name.bezier] };
  return null;
}

const cubic = (s, a, b) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;

/**
 * The value of a cubic bezier easing from (0, 0) to (1, 1) at normalised time u: the curve's parameter is found
 * by bisection on its x in double precision (64 halvings), then its y is returned. Expects x1 and x2 within 0..1.
 */
export function bezierY(u, x1, y1, x2, y2) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 64; i++) {
    const s = 0.5 * (lo + hi);
    if (cubic(s, x1, x2) < u) lo = s; else hi = s;
  }
  return cubic(0.5 * (lo + hi), y1, y2);
}

/** Progress 0..1 (or past it, for overshoot) along a segment shaped by a canonical `out`, at normalised time u. */
function progress(out, u) {
  if (out === "hold") return u >= 1 ? 1 : 0;
  if (out === "linear") return clamp01(u);
  return bezierY(u, ...out.bezier);
}

/**
 * A channel's value at time t (seconds). A channel is a number, { keys: [{ t, v, out }] } where `out` shapes the
 * segment that starts at its key, or { samples: { step, v } } read as linear keys at 0, step, 2 step, ...
 * Before the first key and after the last the value is held (constant extrapolation).
 */
export function evaluate(channel, t) {
  if (isNum(channel)) return channel;
  if (isObj(channel) && Array.isArray(channel.keys)) {
    const k = channel.keys;
    if (t <= k[0].t) return k[0].v;
    if (t >= k[k.length - 1].t) return k[k.length - 1].v;
    let lo = 0, hi = k.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (k[mid].t <= t) lo = mid; else hi = mid;
    }
    const a = k[lo], b = k[lo + 1];
    const out = expandEasing(a.out);
    return a.v + progress(out, (t - a.t) / (b.t - a.t)) * (b.v - a.v);
  }
  if (isObj(channel) && isObj(channel.samples)) {
    const { step, v } = channel.samples;
    if (t <= 0) return v[0];
    const x = t / step;
    const i = Math.floor(x);
    if (i >= v.length - 1) return v[v.length - 1];
    return v[i] + (v[i + 1] - v[i]) * (x - i);
  }
  throw new Error(`not a channel: ${fmt(channel)}`);
}

/** The number of frames a move renders: round(duration x fps) + 1, both ends included. */
export function frameCount(move) {
  return Math.round(move.duration * move.fps[0] / move.fps[1]) + 1;
}

/** How many evenly stepped samples cover 0..duration, the last at or past the end. */
function sampleCount(duration, step) {
  return Math.ceil(duration / step - EPS) + 1;
}

// ---- orientation and projection --------------------------------------------------------------

/**
 * The camera's world axes for yaw, pitch and roll in degrees: { right, forward, up }, the columns of
 * Rz(yaw) . Rx(pitch) . Ry(-roll). Yaw +10 turns forward to (-0.1736, 0.9848, 0); pitch +10 to (0, 0.9848, 0.1736);
 * roll +10 (at zero yaw and pitch) gives up (-0.1736, 0, 0.9848) and right (0.9848, 0, 0.1736).
 */
export function basis(yaw, pitch, roll) {
  const cy = Math.cos(yaw * D2R), sy = Math.sin(yaw * D2R);
  const cp = Math.cos(pitch * D2R), sp = Math.sin(pitch * D2R);
  const cr = Math.cos(roll * D2R), sr = Math.sin(roll * D2R);
  const turn = ([x, y, z]) => {
    const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
    return [x * cy - y1 * sy, x * sy + y1 * cy, z1];
  };
  return { right: turn([cr, 0, sr]), forward: turn([0, 1, 0]), up: turn([-sr, 0, cr]) };
}

const compiledCache = new WeakMap();
function plain(move) {
  if (!Array.isArray(move.rig) || move.rig.length === 0) return move;
  if (!compiledCache.has(move)) compiledCache.set(move, compileRigs(move));
  return compiledCache.get(move);
}

/**
 * Every channel of a move at time t, plus `hfov` = 2 atan(sensorWidth / (2 focal)) and `vfov` from the sensor
 * height, in degrees. A move that carries rigs is compiled first (once per move object).
 */
export function sample(move, t) {
  const m = plain(move);
  const out = {};
  for (const c of CHANNELS) out[c] = evaluate(m.channels[c], t);
  const [sw, sh] = m.sensor;
  out.hfov = 2 * Math.atan(sw / (2 * out.focal)) * R2D;
  out.vfov = 2 * Math.atan(sh / (2 * out.focal)) * R2D;
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Where a world point lands in the frame at time t. x and y are -1..1 across the frame (x to the right, y up),
 * u and v are 0..1 from the top-left corner (the shot.json box convention), depth is metres along the view axis.
 * The picture is taken to have the sensor's aspect. x, y, u and v are null when the point is not in front.
 */
export function project(move, t, point) {
  const s = sample(move, t);
  const b = basis(s.yaw, s.pitch, s.roll);
  const d = sub(point, [s.x, s.y, s.z]);
  const depth = dot(d, b.forward);
  const inFront = depth > EPS;
  if (!inFront) return { x: null, y: null, u: null, v: null, depth, inFront: false, inFrame: false };
  const m = plain(move);
  const x = dot(d, b.right) / (depth * m.sensor[0] / (2 * s.focal));
  const y = dot(d, b.up) / (depth * m.sensor[1] / (2 * s.focal));
  return { x, y, u: (x + 1) / 2, v: (1 - y) / 2, depth, inFront, inFrame: Math.abs(x) <= 1 && Math.abs(y) <= 1 };
}

// ---- validation ------------------------------------------------------------------------------

function closed(obj, allowed, where, problems) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) problems.push(`${where} has an unknown field '${k}' (allowed: ${allowed.join(", ")})`);
}

function checkOut(out, where, problems) {
  if (out === undefined) return;
  if (typeof out === "string") {
    if (!Object.hasOwn(EASINGS, out)) problems.push(`${where}: unknown easing '${out}' (known: ${Object.keys(EASINGS).join(", ")})`);
    return;
  }
  if (isObj(out) && Object.hasOwn(out, "bezier")) {
    closed(out, ["bezier"], where, problems);
    const b = out.bezier;
    if (!Array.isArray(b) || b.length !== 4 || !b.every(isNum)) { problems.push(`${where}: a bezier is four numbers [x1, y1, x2, y2]`); return; }
    if (b[0] < 0 || b[0] > 1 || b[2] < 0 || b[2] > 1) {
      problems.push(`${where}: bezier x1 and x2 must be within 0..1, got ${b[0]} and ${b[2]} (a handle outside its segment is refused or bent by Blender and Unreal)`);
    }
    return;
  }
  problems.push(`${where}: out is "hold", "linear", an easing name, or { "bezier": [x1, y1, x2, y2] }, got ${fmt(out)}`);
}

function checkChannel(ch, where, duration, problems) {
  if (isNum(ch)) return;
  if (isObj(ch) && Object.hasOwn(ch, "keys")) {
    closed(ch, ["keys"], where, problems);
    if (!Array.isArray(ch.keys) || ch.keys.length === 0) { problems.push(`${where}: keys must be a list of at least one key`); return; }
    let prev = -Infinity;
    ch.keys.forEach((k, i) => {
      const at = `${where} key ${i}`;
      if (!isObj(k)) { problems.push(`${at} must be an object { t, v, out }`); return; }
      closed(k, ["t", "v", "out"], at, problems);
      if (!isNum(k.t) || !isNum(k.v)) { problems.push(`${at}: t and v must be numbers`); return; }
      if (k.t <= prev) problems.push(`${at}: keys must be in time order with no two at one time (t ${k.t} after ${prev})`);
      if (k.t < -EPS || (isNum(duration) && k.t > duration + EPS)) problems.push(`${at}: t ${k.t} is outside the move (0..${duration} s)`);
      prev = k.t;
      checkOut(k.out, at, problems);
    });
    return;
  }
  if (isObj(ch) && Object.hasOwn(ch, "samples")) {
    closed(ch, ["samples"], where, problems);
    const s = ch.samples;
    if (!isObj(s)) { problems.push(`${where}: samples is { step, v }`); return; }
    closed(s, ["step", "v"], `${where} samples`, problems);
    if (!isNum(s.step) || s.step <= 0) problems.push(`${where}: samples step must be a positive number of seconds`);
    if (!Array.isArray(s.v) || s.v.length === 0 || !s.v.every(isNum)) { problems.push(`${where}: samples v must be a list of numbers`); return; }
    if (isNum(s.step) && isNum(duration) && (s.v.length - 1) * s.step < duration - EPS) problems.push(`${where}: samples end at ${(s.v.length - 1) * s.step} s, before the move does (${duration} s)`);
    return;
  }
  problems.push(`${where}: a channel is a number, { "keys": [...] }, or { "samples": { "step", "v" } }`);
}

const pointOrTrack = (v, where, duration, problems) => {
  if (isPoint(v)) return;
  if (isObj(v)) {
    closed(v, ["x", "y", "z"], where, problems);
    for (const c of ["x", "y", "z"]) {
      if (!Object.hasOwn(v, c)) problems.push(`${where} is missing '${c}'`);
      else checkChannel(v[c], `${where}.${c}`, duration, problems);
    }
    return;
  }
  problems.push(`${where} is a point [x, y, z] or a track { x, y, z } of channels`);
};

/** The channels a rig entry writes (handheld adds onto channels instead, so it writes none). */
function rigWrites(rig) {
  const aimed = rig.aim !== undefined ? ["yaw", "pitch"] : [];
  switch (rig.type) {
    case "orbit": return ["x", "y", "z", "yaw", "pitch"];
    case "path": case "crane": case "follow": return ["x", "y", "z", ...aimed];
    case "lookAt": return ["yaw", "pitch"];
    case "handheld": return rig.position ? ["x", "y", "z", "yaw", "pitch", "roll"] : ["yaw", "pitch", "roll"];
    default: return [];
  }
}

function checkRig(rig, where, duration, problems) {
  if (!isObj(rig)) { problems.push(`${where} must be an object with a type`); return; }
  const need = (field, ok, what) => {
    if (!Object.hasOwn(rig, field)) problems.push(`${where} (${rig.type}) needs '${field}': ${what}`);
    else if (!ok(rig[field])) problems.push(`${where} (${rig.type}): '${field}' must be ${what}, got ${fmt(rig[field])}`);
  };
  const may = (field, ok, what) => { if (Object.hasOwn(rig, field) && !ok(rig[field])) problems.push(`${where} (${rig.type}): '${field}' must be ${what}, got ${fmt(rig[field])}`); };
  switch (rig.type) {
    case "orbit":
      closed(rig, ["type", "target", "radius", "height", "start", "sweep", "ease"], where, problems);
      need("target", isPoint, "a point [x, y, z]");
      need("radius", (v) => isNum(v) && v > 0, "a positive number of metres");
      may("height", isNum, "a number of metres");
      may("start", isNum, "a number of degrees");
      need("sweep", isNum, "a number of degrees");
      checkOut(rig.ease, `${where} ease`, problems);
      break;
    case "path":
      closed(rig, ["type", "points", "u", "aim"], where, problems);
      need("points", (v) => Array.isArray(v) && v.length >= 2 && v.every(isPoint), "a list of at least two points [x, y, z]");
      if (Object.hasOwn(rig, "u")) checkChannel(rig.u, `${where} u`, duration, problems);
      may("aim", (v) => v === "tangent" || isPoint(v), `"tangent" or a point [x, y, z]`);
      break;
    case "crane":
      closed(rig, ["type", "base", "arm", "swing", "boom", "aim"], where, problems);
      need("base", isPoint, "a point [x, y, z]");
      for (const f of ["arm", "swing", "boom"]) {
        if (!Object.hasOwn(rig, f)) problems.push(`${where} (crane) needs '${f}': a channel`);
        else checkChannel(rig[f], `${where} ${f}`, duration, problems);
      }
      may("aim", isPoint, "a point [x, y, z]");
      break;
    case "follow":
      closed(rig, ["type", "subject", "offset", "lag", "aim"], where, problems);
      if (!Object.hasOwn(rig, "subject")) problems.push(`${where} (follow) needs 'subject': a point or a track { x, y, z }`);
      else pointOrTrack(rig.subject, `${where} subject`, duration, problems);
      may("offset", isPoint, "a vector [dx, dy, dz] in metres");
      may("lag", (v) => isNum(v) && v >= 0, "a number of seconds, 0 or more");
      may("aim", (v) => v === "subject", `"subject"`);
      break;
    case "lookAt":
      closed(rig, ["type", "target"], where, problems);
      if (!Object.hasOwn(rig, "target")) problems.push(`${where} (lookAt) needs 'target': a point or a track { x, y, z }`);
      else pointOrTrack(rig.target, `${where} target`, duration, problems);
      break;
    case "handheld":
      closed(rig, ["type", "seed", "amplitude", "frequency", "octaves", "position"], where, problems);
      need("seed", Number.isInteger, "a whole number");
      need("amplitude", (v) => isNum(v) && v >= 0, "a number of degrees, 0 or more");
      need("frequency", (v) => isNum(v) && v > 0, "a positive number of hertz");
      may("octaves", (v) => Number.isInteger(v) && v >= 1 && v <= 8, "a whole number from 1 to 8");
      may("position", (v) => isNum(v) && v >= 0, "a number of metres, 0 or more");
      break;
    default:
      problems.push(`${where}: unknown rig type ${fmt(rig.type)} (known: ${RIG_TYPES.join(", ")})`);
  }
}

const MOVE_FIELDS = ["schema", "kind", "name", "fps", "duration", "sensor", "channels", "rig", "motionBlur", "source"];

/** The problems with a move, each one sentence; an empty list means it is sound. */
export function validateMove(move) {
  const problems = [];
  if (!isObj(move)) return ["a move must be a JSON object"];
  closed(move, MOVE_FIELDS, "the move", problems);
  if (move.schema !== 1) problems.push(`schema must be 1, got ${fmt(move.schema)}`);
  if (move.kind !== "move") problems.push(`kind must be "move", got ${fmt(move.kind)}`);
  if (typeof move.name !== "string" || move.name === "") problems.push("name must be a non-empty string");
  if (!Array.isArray(move.fps) || move.fps.length !== 2 || !move.fps.every((n) => Number.isInteger(n) && n > 0)) {
    problems.push(`fps must be [numerator, denominator], two positive whole numbers such as [24, 1] or [24000, 1001], got ${fmt(move.fps)}`);
  }
  const duration = move.duration;
  if (!isNum(duration) || duration <= 0) problems.push(`duration must be a positive number of seconds, got ${fmt(duration)}`);
  if (!Array.isArray(move.sensor) || move.sensor.length !== 2 || !move.sensor.every((n) => isNum(n) && n > 0)) {
    problems.push(`sensor must be [width, height] in millimetres, got ${fmt(move.sensor)}`);
  }
  if (Object.hasOwn(move, "motionBlur") && typeof move.motionBlur !== "boolean") problems.push("motionBlur must be true or false");
  if (Object.hasOwn(move, "source") && !isObj(move.source)) problems.push("source must be an object");
  const written = new Set();
  if (Object.hasOwn(move, "rig")) {
    if (!Array.isArray(move.rig)) problems.push("rig must be a list of rig entries");
    else move.rig.forEach((r, i) => { checkRig(r, `rig ${i}`, duration, problems); if (isObj(r)) for (const c of rigWrites(r)) written.add(c); });
  }
  if (!isObj(move.channels)) { problems.push("channels must be an object of the channels x, y, z, yaw, pitch, roll, focal, focus, aperture"); return problems; }
  for (const name of Object.keys(move.channels)) {
    if (!CHANNELS.includes(name)) problems.push(`unknown channel '${name}' (the channels are ${CHANNELS.join(", ")})`);
    else checkChannel(move.channels[name], `channel ${name}`, duration, problems);
  }
  for (const c of CHANNELS) {
    if (!Object.hasOwn(move.channels, c) && !written.has(c)) problems.push(`channel '${c}' is missing (every channel is required unless a rig writes it)`);
  }
  return problems;
}

const RECIPE_FIELDS = ["schema", "kind", "id", "title", "expresses", "pairs", "misuse", "layer", "leavesSubject", "params", "start", "lens", "layers"];
const AXES = ["forward", "right", "up", "world"];
const COMMON = ["form", "when"];
const LAYER_FIELDS = {
  static: ["values"],
  translate: ["axis", "distance", "direction", "by", "ease", "span"],
  rotate: ["yaw", "pitch", "roll", "ease", "span"],
  zoom: ["from", "to", "ease", "span"],
  focus: ["from", "to", "ease", "span"],
  dollyZoom: ["from", "to", "ease", "span"],
  settle: ["amount"],
  orbit: ["target", "radius", "height", "start", "sweep", "ease"],
  path: ["points", "u", "aim"],
  crane: ["arm", "from", "to", "ease", "anchor", "aim"],
  follow: ["distance", "height", "side", "lag", "speed", "aim"],
  lookAt: ["target"],
  handheld: ["seed", "amplitude", "frequency", "octaves", "position"],
};

/** The problems with a recipe, each one sentence; an empty list means it is sound. */
export function validateRecipe(recipe) {
  const problems = [];
  if (!isObj(recipe)) return ["a recipe must be a JSON object"];
  closed(recipe, RECIPE_FIELDS, "the recipe", problems);
  if (recipe.schema !== 1) problems.push(`schema must be 1, got ${fmt(recipe.schema)}`);
  if (recipe.kind !== "recipe") problems.push(`kind must be "recipe", got ${fmt(recipe.kind)}`);
  if (typeof recipe.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(recipe.id)) problems.push(`id must be lowercase words joined by hyphens, got ${fmt(recipe.id)}`);
  const id = typeof recipe.id === "string" ? recipe.id : "recipe";
  for (const f of ["title", "expresses", "pairs", "misuse"]) {
    if (typeof recipe[f] !== "string" || recipe[f].trim() === "") problems.push(`${id}: '${f}' must be a sentence`);
  }
  if (Object.hasOwn(recipe, "layer") && typeof recipe.layer !== "boolean") problems.push(`${id}: 'layer' must be true or false`);
  if (Object.hasOwn(recipe, "leavesSubject") && typeof recipe.leavesSubject !== "boolean") problems.push(`${id}: 'leavesSubject' must be true or false (true when turning away from the subject is the point of the move)`);
  const params = isObj(recipe.params) ? recipe.params : {};
  if (!isObj(recipe.params)) problems.push(`${id}: params must be an object of named parameters`);
  for (const [name, p] of Object.entries(params)) {
    const at = `${id} param ${name}`;
    if (!isObj(p)) { problems.push(`${at} must be an object`); continue; }
    closed(p, ["default", "min", "max", "unit", "doc", "options"], at, problems);
    if (typeof p.doc !== "string" || p.doc === "") problems.push(`${at}: doc must say what it does`);
    if (typeof p.unit !== "string") problems.push(`${at}: unit must be a string ("" for none)`);
    if (Object.hasOwn(p, "options")) {
      if (!Array.isArray(p.options) || p.options.length === 0 || !p.options.every((o) => typeof o === "string")) problems.push(`${at}: options must be a list of words`);
      else if (!p.options.includes(p.default)) problems.push(`${at}: default ${fmt(p.default)} is not one of its options`);
      if (Object.hasOwn(p, "min") || Object.hasOwn(p, "max")) problems.push(`${at}: a parameter takes options or min and max, not both`);
    } else if (![p.default, p.min, p.max].every(isNum)) {
      problems.push(`${at}: default, min and max must be numbers`);
    } else if (!(p.min <= p.default && p.default <= p.max)) {
      problems.push(`${at}: default ${p.default} is outside ${p.min}..${p.max}`);
    }
  }
  if (!isObj(params.duration) || Object.hasOwn(params.duration, "options")) problems.push(`${id}: every recipe declares a numeric 'duration' parameter in seconds`);

  const numParam = (n) => isObj(params[n]) && !Object.hasOwn(params[n], "options");
  const num = (v, at) => {
    if (isNum(v)) return;
    if (isRef(v)) { if (!numParam(v.param)) problems.push(`${at}: names ${fmt(v.param)}, which is not a numeric parameter of this recipe`); return; }
    problems.push(`${at}: must be a number or { "param": "<name>" }, got ${fmt(v)}`);
  };
  const vec = (v, at) => { if (!Array.isArray(v) || v.length !== 3) problems.push(`${at}: must be three values [x, y, z]`); else v.forEach((e, i) => num(e, `${at}[${i}]`)); };
  const optNum = (layer, f, at) => { if (Object.hasOwn(layer, f)) num(layer[f], `${at} ${f}`); };

  if (Object.hasOwn(recipe, "start")) {
    const s = recipe.start;
    if (!isObj(s)) problems.push(`${id}: start must be { distance, azimuth, elevation, lookAt }`);
    else {
      closed(s, ["distance", "azimuth", "elevation", "lookAt"], `${id} start`, problems);
      for (const f of ["distance", "azimuth", "elevation"]) optNum(s, f, `${id} start`);
      if (Object.hasOwn(s, "lookAt") && s.lookAt !== "subject") problems.push(`${id} start: lookAt must be "subject"`);
    }
  }
  if (Object.hasOwn(recipe, "lens")) {
    const l = recipe.lens;
    if (!isObj(l)) problems.push(`${id}: lens must be { focal, aperture, focus }`);
    else {
      closed(l, ["focal", "aperture", "focus"], `${id} lens`, problems);
      optNum(l, "focal", `${id} lens`);
      optNum(l, "aperture", `${id} lens`);
      if (Object.hasOwn(l, "focus") && l.focus !== "subject") num(l.focus, `${id} lens focus`);
    }
  }
  if (!Array.isArray(recipe.layers) || recipe.layers.length === 0) { problems.push(`${id}: layers must be a list of at least one layer`); return problems; }
  recipe.layers.forEach((layer, i) => {
    const at = `${id} layer ${i}`;
    if (!isObj(layer) || !LAYER_FORMS.includes(layer.form)) { problems.push(`${at}: unknown form ${fmt(layer?.form)} (known: ${LAYER_FORMS.join(", ")})`); return; }
    closed(layer, [...COMMON, ...LAYER_FIELDS[layer.form]], `${at} (${layer.form})`, problems);
    if (Object.hasOwn(layer, "when") && layer.when !== "alone") problems.push(`${at}: when must be "alone"`);
    if (Object.hasOwn(layer, "ease")) checkOut(layer.ease, `${at} ease`, problems);
    if (Object.hasOwn(layer, "span")) {
      if (!Array.isArray(layer.span) || layer.span.length !== 2) problems.push(`${at}: span is [start, end] in seconds`);
      else layer.span.forEach((e, k) => num(e, `${at} span[${k}]`));
    }
    const needNum = (f) => { if (!Object.hasOwn(layer, f)) problems.push(`${at} (${layer.form}) needs '${f}'`); else num(layer[f], `${at} ${f}`); };
    switch (layer.form) {
      case "static":
        if (Object.hasOwn(layer, "values")) {
          if (!isObj(layer.values)) problems.push(`${at}: values is an object of channel values`);
          else for (const [c, v] of Object.entries(layer.values)) {
            if (!CHANNELS.includes(c)) problems.push(`${at}: unknown channel '${c}'`);
            else num(v, `${at} values.${c}`);
          }
        }
        break;
      case "translate": {
        const a = layer.axis;
        if (isRef(a)) {
          const p = params[a.param];
          if (!isObj(p) || !Array.isArray(p.options) || !p.options.every((o) => AXES.includes(o) && o !== "world")) problems.push(`${at}: axis names ${fmt(a.param)}, which is not a parameter whose options are forward, right, up`);
        } else if (!AXES.includes(a)) problems.push(`${at}: axis must be forward, right, up or world, got ${fmt(a)}`);
        if (a === "world") vec(layer.by, `${at} by`);
        else needNum("distance");
        optNum(layer, "direction", at);
        break;
      }
      case "rotate":
        if (!["yaw", "pitch", "roll"].some((f) => Object.hasOwn(layer, f))) problems.push(`${at} (rotate) needs at least one of yaw, pitch, roll`);
        for (const f of ["yaw", "pitch", "roll"]) optNum(layer, f, at);
        break;
      case "zoom": case "focus":
        optNum(layer, "from", at); needNum("to");
        break;
      case "dollyZoom":
        needNum("from"); needNum("to");
        break;
      case "settle":
        needNum("amount");
        break;
      case "orbit":
        if (Object.hasOwn(layer, "target") && layer.target !== "subject") vec(layer.target, `${at} target`);
        needNum("radius"); needNum("sweep"); optNum(layer, "height", at); optNum(layer, "start", at);
        break;
      case "path":
        if (!Array.isArray(layer.points) || layer.points.length < 2) problems.push(`${at}: points must be a list of at least two points`);
        else layer.points.forEach((p, k) => vec(p, `${at} points[${k}]`));
        if (Object.hasOwn(layer, "u")) checkChannel(layer.u, `${at} u`, undefined, problems);
        if (Object.hasOwn(layer, "aim") && layer.aim !== "tangent" && layer.aim !== "subject") vec(layer.aim, `${at} aim`);
        break;
      case "crane":
        needNum("arm"); needNum("from"); needNum("to");
        if (Object.hasOwn(layer, "anchor") && !["start", "end"].includes(layer.anchor)) problems.push(`${at}: anchor must be "start" or "end"`);
        if (Object.hasOwn(layer, "aim") && layer.aim !== "subject") problems.push(`${at}: aim must be "subject"`);
        break;
      case "follow":
        needNum("distance"); optNum(layer, "height", at); optNum(layer, "lag", at); optNum(layer, "speed", at);
        if (Object.hasOwn(layer, "side") && !["behind", "ahead", "left", "right"].includes(layer.side)) problems.push(`${at}: side must be behind, ahead, left or right`);
        if (Object.hasOwn(layer, "aim") && layer.aim !== "subject") problems.push(`${at}: aim must be "subject"`);
        break;
      case "lookAt":
        if (Object.hasOwn(layer, "target") && layer.target !== "subject") vec(layer.target, `${at} target`);
        break;
      case "handheld":
        needNum("seed"); needNum("amplitude"); needNum("frequency"); optNum(layer, "octaves", at); optNum(layer, "position", at);
        break;
    }
  });
  return problems;
}

// ---- rigs ------------------------------------------------------------------------------------

/** A 32-bit integer hash (the lowbias32 mixer): the only source of noise, so a seed gives the same shake everywhere. */
function mix32(a) {
  a = Math.imul(a ^ (a >>> 16), 0x7feb352d);
  a = Math.imul(a ^ (a >>> 15), 0x846ca68b);
  return (a ^ (a >>> 16)) >>> 0;
}
function gradient(seed, stream, octave, i) {
  let h = mix32((seed | 0) ^ 0x9e3779b9);
  h = mix32(h ^ Math.imul(stream + 1, 0x85ebca6b));
  h = mix32(h ^ Math.imul(octave + 1, 0xc2b2ae35));
  h = mix32(h ^ (i | 0));
  return h / 2147483648 - 1;
}
/** Seeded 1D gradient noise summed over octaves: zero at t = 0, centred on zero, roughly -1..1. */
function noise(seed, stream, x, octaves) {
  let sum = 0, norm = 0;
  for (let k = 0; k < octaves; k++) {
    const xs = x * 2 ** k, i = Math.floor(xs), f = xs - i;
    const fade = f * f * f * (f * (f * 6 - 15) + 10);
    const n = (1 - fade) * gradient(seed, stream, k, i) * f + fade * gradient(seed, stream, k, i + 1) * (f - 1);
    const w = 0.5 ** k;
    sum += 2 * n * w;
    norm += w;
  }
  return sum / norm;
}

/** Uniform Catmull-Rom through the points, the ends extended by reflection; s runs 0..points.length-1. */
function crPoint(pts, s, tangent = false) {
  const m = pts.length - 1;
  const k = Math.min(Math.floor(s), m - 1);
  const f = s - k;
  const p1 = pts[k], p2 = pts[k + 1];
  const p0 = k > 0 ? pts[k - 1] : p1.map((c, j) => 2 * c - p2[j]);
  const p3 = k + 2 <= m ? pts[k + 2] : p2.map((c, j) => 2 * c - p1[j]);
  return [0, 1, 2].map((j) => {
    const a = 2 * p1[j], b = p2[j] - p0[j], c = 2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j], d = -p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j];
    return tangent ? 0.5 * (b + 2 * c * f + 3 * d * f * f) : 0.5 * (a + b * f + c * f * f + d * f * f * f);
  });
}
const PATH_SUB = 512;
const pathCache = new WeakMap();
function pathTable(pts) {
  if (pathCache.has(pts)) return pathCache.get(pts);
  const n = (pts.length - 1) * PATH_SUB;
  const s = new Float64Array(n + 1), len = new Float64Array(n + 1);
  let prev = crPoint(pts, 0);
  for (let i = 1; i <= n; i++) {
    s[i] = i / PATH_SUB;
    const p = crPoint(pts, s[i]);
    len[i] = len[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    prev = p;
  }
  const table = { s, len, total: len[n] };
  pathCache.set(pts, table);
  return table;
}
/** The curve parameter at fraction u (0..1) of the path's length: what makes `u` even in distance. */
function pathParam(table, u) {
  const L = clamp01(u) * table.total;
  let lo = 0, hi = table.len.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table.len[mid] <= L) lo = mid; else hi = mid;
  }
  const span = table.len[hi] - table.len[lo];
  return table.s[lo] + (span > 0 ? (L - table.len[lo]) / span : 0) * (table.s[hi] - table.s[lo]);
}

const unwrapNear = (deg, ref) => deg + 360 * Math.round((ref - deg) / 360);
function aimAt(s, target, ref) {
  const dx = target[0] - s.x, dy = target[1] - s.y, dz = target[2] - s.z;
  const flat = Math.hypot(dx, dy);
  s.yaw = flat < 1e-12 ? ref : unwrapNear(Math.atan2(-dx, dy) * R2D, ref);
  s.pitch = Math.atan2(dz, flat) * R2D;
}
function aimAlong(s, dir, ref) { aimAt(s, [s.x + dir[0], s.y + dir[1], s.z + dir[2]], ref); }
const trackAt = (v, t) => (isPoint(v) ? v : [evaluate(v.x, t), evaluate(v.y, t), evaluate(v.z, t)]);

function applyRig(rig, s, t, duration, ref) {
  switch (rig.type) {
    case "orbit": {
      const r = rig.radius, h = rig.height ?? 0;
      const a = (rig.start ?? 0) + rig.sweep * progress(expandEasing(rig.ease), t / duration);
      s.x = rig.target[0] + r * Math.sin(a * D2R);
      s.y = rig.target[1] - r * Math.cos(a * D2R);
      s.z = rig.target[2] + h;
      s.yaw = a;
      s.pitch = -Math.atan2(h, r) * R2D;
      break;
    }
    case "path": {
      const table = pathTable(rig.points);
      const u = rig.u === undefined ? t / duration : evaluate(rig.u, t);
      const p = pathParam(table, u);
      [s.x, s.y, s.z] = crPoint(rig.points, p);
      if (rig.aim === "tangent") aimAlong(s, crPoint(rig.points, p, true), ref);
      else if (rig.aim !== undefined) aimAt(s, rig.aim, ref);
      break;
    }
    case "crane": {
      const arm = evaluate(rig.arm, t), sw = evaluate(rig.swing, t) * D2R, b = evaluate(rig.boom, t) * D2R;
      s.x = rig.base[0] - arm * Math.sin(sw) * Math.cos(b);
      s.y = rig.base[1] + arm * Math.cos(sw) * Math.cos(b);
      s.z = rig.base[2] + arm * Math.sin(b);
      if (rig.aim !== undefined) aimAt(s, rig.aim, ref);
      break;
    }
    case "follow": {
      const at = trackAt(rig.subject, t - (rig.lag ?? 0));
      const off = rig.offset ?? [0, 0, 0];
      s.x = at[0] + off[0]; s.y = at[1] + off[1]; s.z = at[2] + off[2];
      if (rig.aim === "subject") aimAt(s, trackAt(rig.subject, t), ref);
      break;
    }
    case "lookAt":
      aimAt(s, trackAt(rig.target, t), ref);
      break;
    case "handheld": {
      const x = t * rig.frequency, oct = rig.octaves ?? 2, a = rig.amplitude;
      s.yaw += a * noise(rig.seed, 0, x, oct);
      s.pitch += a * noise(rig.seed, 1, x, oct);
      s.roll += 0.5 * a * noise(rig.seed, 2, x, oct);
      if (rig.position) {
        s.x += rig.position * noise(rig.seed, 3, x, oct);
        s.y += rig.position * noise(rig.seed, 4, x, oct);
        s.z += rig.position * noise(rig.seed, 5, x, oct);
      }
      break;
    }
  }
}

/**
 * A move with its `rig` entries compiled away: every channel a rig writes (or adds onto) becomes a samples channel
 * stepped one frame, a quarter frame when the move sets motionBlur. Rigs run in list order over the move's own
 * channels at each sample. Yaw stays unwrapped: an aimed yaw is taken nearest the previous sample's.
 */
export function compileRigs(move) {
  const out = clone(move);
  delete out.rig;
  const rigs = Array.isArray(move.rig) ? move.rig : [];
  if (rigs.length === 0) return out;
  const frame = move.fps[1] / move.fps[0];
  const step = move.motionBlur ? frame / 4 : frame;
  const n = sampleCount(move.duration, step);
  const written = new Set();
  for (const r of rigs) for (const c of rigWrites(r)) written.add(c);
  const cols = Object.fromEntries([...written].map((c) => [c, new Array(n)]));
  let prevYaw = null;
  for (let i = 0; i < n; i++) {
    const t = i * step;
    const s = {};
    for (const c of CHANNELS) s[c] = move.channels[c] === undefined ? 0 : evaluate(move.channels[c], t);
    for (const r of rigs) applyRig(r, s, t, move.duration, prevYaw ?? s.yaw);
    for (const c of written) cols[c][i] = s[c];
    prevYaw = s.yaw;
  }
  for (const c of written) out.channels[c] = { samples: { step, v: cols[c] } };
  return out;
}

// ---- recipes ---------------------------------------------------------------------------------

const normFps = (fps) => (isNum(fps) ? [fps, 1] : fps);
const sameOut = (a, b) => fmt(expandEasing(a)) === fmt(expandEasing(b));

/**
 * Resolve a recipe with parameters into a move. ctx: { fps ([n, d] or a number, default [24, 1]), subject
 * ({ position, width, track }), sensor, motionBlur, onto (a move the layers add onto instead of a fresh camera) }.
 * Translate, rotate, zoom, focus, dolly-zoom and settle give exact per-channel beziers; rig forms give samples.
 * Throws an Error listing the problems when the recipe or a parameter is unsound.
 */
export function resolveRecipe(recipe, params = {}, ctx = {}) {
  return resolveWithSubject(recipe, params, ctx).move;
}

/**
 * Where a subject is out of the picture over a move, sampled once a frame: [{ from, to, how }] in seconds, `how`
 * "behind the camera" when it was behind for the whole stretch, else "out of frame". `subject` is a point, or a function of time for one that moves. An
 * empty list means it holds the frame from the first frame to the last.
 */
export function subjectLeaves(move, subject) {
  const at = typeof subject === "function" ? subject : () => subject;
  const frame = move.fps[1] / move.fps[0], n = sampleCount(move.duration, frame), spans = [];
  const tidy = (t) => Number(t.toFixed(4));
  for (let i = 0; i < n; i++) {
    const t = Math.min(i * frame, move.duration), p = project(move, t, at(t));
    if (p.inFrame) continue;
    const last = spans.at(-1);
    if (last && last.i === i - 1) { last.to = tidy(t); last.i = i; last.behind &&= !p.inFront; } else spans.push({ from: tidy(t), to: tidy(t), behind: !p.inFront, i });
  }
  // one stretch is one span: behind the camera only when it never came round in front
  return spans.map(({ from, to, behind }) => ({ from, to, how: behind ? "behind the camera" : "out of frame" }));
}

/**
 * resolveRecipe, with the subject the move was resolved against: { move, subjectAt }. `subjectAt(t)` is where the
 * subject is at time t: the point given (or the default), or its place along its walk for a recipe that follows
 * one. That is what a framing check needs, since a fixed point says nothing about a subject that moves.
 */
export function resolveWithSubject(recipe, params = {}, ctx = {}) {
  const problems = validateRecipe(recipe);
  if (problems.length) throw new Error(`recipe ${recipe?.id ?? "?"} is unsound: ${problems.join("; ")}`);
  const values = {};
  for (const name of Object.keys(params)) if (!Object.hasOwn(recipe.params, name)) problems.push(`unknown parameter '${name}' (this recipe takes ${Object.keys(recipe.params).join(", ")})`);
  for (const [name, p] of Object.entries(recipe.params)) {
    const v = Object.hasOwn(params, name) ? params[name] : p.default;
    if (p.options) { if (!p.options.includes(v)) problems.push(`${name} must be one of ${p.options.join(", ")}, got ${fmt(v)}`); }
    else if (!isNum(v)) problems.push(`${name} must be a number, got ${fmt(v)}`);
    else if (v < p.min || v > p.max) problems.push(`${name} ${v} is outside ${p.min}..${p.max} ${p.unit}`.trim());
    values[name] = v;
  }
  let onto = null;
  if (ctx.onto) {
    const bad = validateMove(ctx.onto);
    if (bad.length) problems.push(`the move to add onto is unsound: ${bad.join("; ")}`);
    else onto = compileRigs(ctx.onto);
  }
  if (problems.length) throw new Error(`recipe ${recipe.id}: ${problems.join("; ")}`);

  const val = (v) => (isRef(v) ? values[v.param] : Array.isArray(v) ? v.map(val) : v);
  const fps = normFps(onto ? onto.fps : ctx.fps ?? [24, 1]);
  const duration = onto ? onto.duration : values.duration;
  const sensor = onto ? onto.sensor : ctx.sensor ?? [...DEFAULT_SENSOR];
  const S = ctx.subject?.position ?? [...DEFAULT_SUBJECT.position];
  let subjectTrack = ctx.subject?.track ?? null;
  const subjectAt = (t) => (subjectTrack ? trackAt(subjectTrack, t) : S);
  const frame = fps[1] / fps[0];

  // the camera before any layer: the move added onto, or a fresh camera placed round the subject
  const start = { ...DEFAULT_START, ...(recipe.start ?? {}) };
  const az = onto ? 0 : val(start.azimuth);
  let channels, focusFollows;
  if (onto) {
    channels = clone(onto.channels);
    focusFollows = false;
  } else {
    const d = val(start.distance), el = val(start.elevation);
    const lens = { ...DEFAULT_LENS, ...(recipe.lens ?? {}) };
    channels = {
      x: S[0] + d * Math.sin(az * D2R) * Math.cos(el * D2R),
      y: S[1] - d * Math.cos(az * D2R) * Math.cos(el * D2R),
      z: S[2] + d * Math.sin(el * D2R),
      yaw: az, pitch: -el, roll: 0,
      focal: val(lens.focal), focus: d, aperture: val(lens.aperture),
    };
    focusFollows = lens.focus === undefined || lens.focus === "subject";
    if (!focusFollows) channels.focus = val(lens.focus);
  }
  const at = (c, t) => evaluate(channels[c], t);
  const pos = (t) => [at("x", t), at("y", t), at("z", t)];
  const span = (layer) => {
    const [a, b] = layer.span ? val(layer.span) : [0, duration];
    if (!(a >= 0 && b <= duration + EPS && a < b)) throw new Error(`recipe ${recipe.id}: span [${a}, ${b}] must lie within 0..${duration} s and run forward`);
    return [a, b];
  };
  const framesSamples = (fn) => {
    const n = sampleCount(duration, frame);
    return { samples: { step: frame, v: Array.from({ length: n }, (_, i) => fn(i * frame)) } };
  };
  const addDelta = (c, t0, t1, delta, ease) => {
    if (Math.abs(delta) < 1e-15) return;
    const D = { keys: [{ t: t0, v: 0, out: ease }, { t: t1, v: delta }] };
    const C = channels[c];
    const flat = isNum(C) ? C : C.keys && C.keys.every((k) => k.v === C.keys[0].v) ? C.keys[0].v : null;
    if (flat !== null) channels[c] = { keys: [{ t: t0, v: flat, out: ease }, { t: t1, v: flat + delta }] };
    else if (C.keys && C.keys.length === 2 && C.keys[0].t === t0 && C.keys[1].t === t1 && sameOut(C.keys[0].out, ease)) {
      channels[c] = { keys: [{ t: t0, v: C.keys[0].v, out: C.keys[0].out }, { t: t1, v: C.keys[1].v + delta }] };
    } else channels[c] = framesSamples((t) => evaluate(C, t) + evaluate(D, t));
  };
  const setKeys = (c, t0, t1, from, to, ease) => { channels[c] = { keys: [{ t: t0, v: from, out: ease }, { t: t1, v: to }] }; };

  const rigs = [];
  let focusWritten = false;
  for (const layer of recipe.layers) {
    if (layer.when === "alone" && onto) continue;
    const ease = layer.ease ?? "linear";
    switch (layer.form) {
      case "static":
        for (const [c, v] of Object.entries(layer.values ?? {})) { channels[c] = val(v); if (c === "focus") focusWritten = true; }
        break;
      case "translate": {
        const [t0, t1] = span(layer);
        const axis = val(layer.axis);
        let delta;
        if (axis === "world") delta = val(layer.by);
        else {
          const b = basis(at("yaw", t0), at("pitch", t0), at("roll", t0));
          const dir = Math.sign(val(layer.direction ?? 1)) || 1;
          delta = b[axis].map((k) => k * val(layer.distance) * dir);
        }
        ["x", "y", "z"].forEach((c, k) => addDelta(c, t0, t1, delta[k], ease));
        break;
      }
      case "rotate": {
        const [t0, t1] = span(layer);
        for (const c of ["yaw", "pitch", "roll"]) if (Object.hasOwn(layer, c)) addDelta(c, t0, t1, val(layer[c]), ease);
        break;
      }
      case "zoom": case "focus": {
        const [t0, t1] = span(layer);
        const c = layer.form === "zoom" ? "focal" : "focus";
        setKeys(c, t0, t1, layer.from === undefined ? at(c, t0) : val(layer.from), val(layer.to), ease);
        if (c === "focus") focusWritten = true;
        break;
      }
      case "dollyZoom": {
        // along the line to the subject: distance from -> to, focal scaled with it so the subject keeps its width
        const [t0, t1] = span(layer);
        const from = val(layer.from), to = val(layer.to);
        const p0 = pos(t0), toward = sub(S, p0), len = Math.hypot(...toward);
        const u = toward.map((k) => k / len);
        const f0 = at("focal", t0);
        ["x", "y", "z"].forEach((c, k) => setKeys(c, t0, t1, S[k] - u[k] * from, S[k] - u[k] * to, ease));
        setKeys("focal", t0, t1, f0, f0 * to / from, ease);
        break;
      }
      case "settle": {
        const amount = val(layer.amount);
        for (const c of CHANNELS) {
          const k = channels[c]?.keys;
          if (k && k.length >= 2 && k[k.length - 2].v !== k[k.length - 1].v) k[k.length - 2].out = { bezier: [0.34, 1 + amount, 0.64, 1] };
        }
        break;
      }
      case "orbit":
        rigs.push({
          type: "orbit",
          target: layer.target === undefined || layer.target === "subject" ? [...S] : val(layer.target),
          radius: val(layer.radius), height: val(layer.height ?? 0),
          start: layer.start === undefined ? az : val(layer.start),
          sweep: val(layer.sweep), ease,
        });
        break;
      case "path": {
        const r = { type: "path", points: val(layer.points) };
        if (layer.u !== undefined) r.u = clone(layer.u);
        if (layer.aim !== undefined) r.aim = layer.aim === "tangent" ? "tangent" : layer.aim === "subject" ? [...S] : val(layer.aim);
        rigs.push(r);
        break;
      }
      case "crane": {
        const arm = val(layer.arm), from = val(layer.from), to = val(layer.to);
        const anchorT = layer.anchor === "end" ? duration : 0;
        const p = pos(anchorT), sw = at("yaw", anchorT), b = (layer.anchor === "end" ? to : from) * D2R;
        const base = [p[0] + arm * Math.sin(sw * D2R) * Math.cos(b), p[1] - arm * Math.cos(sw * D2R) * Math.cos(b), p[2] - arm * Math.sin(b)];
        const r = { type: "crane", base, arm, swing: sw, boom: { keys: [{ t: 0, v: from, out: ease }, { t: duration, v: to }] } };
        if (layer.aim === "subject") r.aim = [...S];
        rigs.push(r);
        break;
      }
      case "follow": {
        const speed = val(layer.speed ?? 0);
        if (!subjectTrack && speed !== 0) subjectTrack = { x: S[0], y: { keys: [{ t: 0, v: S[1], out: "linear" }, { t: duration, v: S[1] + speed * duration }] }, z: S[2] };
        // the offset is placed by the subject's heading: the walk's +Y, or the track's start-to-end direction
        const a = subjectAt(0), b = subjectAt(duration), flat = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const h = flat > EPS ? [(b[0] - a[0]) / flat, (b[1] - a[1]) / flat] : [0, 1];
        const side = { behind: [-h[0], -h[1]], ahead: h, left: [-h[1], h[0]], right: [h[1], -h[0]] }[layer.side ?? "behind"];
        const dist = val(layer.distance);
        const offset = [side[0] * dist, side[1] * dist, val(layer.height ?? 0)];
        const r = { type: "follow", subject: subjectTrack ? clone(subjectTrack) : [...S], offset, lag: val(layer.lag ?? 0) };
        if (layer.aim === "subject") r.aim = "subject";
        rigs.push(r);
        break;
      }
      case "lookAt":
        rigs.push({ type: "lookAt", target: layer.target === undefined || layer.target === "subject" ? (subjectTrack ? clone(subjectTrack) : [...S]) : val(layer.target) });
        break;
      case "handheld": {
        const r = { type: "handheld", seed: Math.round(val(layer.seed)), amplitude: val(layer.amplitude), frequency: val(layer.frequency) };
        if (layer.octaves !== undefined) r.octaves = Math.round(val(layer.octaves));
        if (layer.position !== undefined) r.position = val(layer.position);
        rigs.push(r);
        break;
      }
    }
  }

  const move = { schema: 1, kind: "move", name: recipe.id, fps: [...fps], duration, sensor: [...sensor], channels };
  if (ctx.motionBlur || onto?.motionBlur) move.motionBlur = true;
  if (rigs.length) move.rig = rigs;
  const compiled = compileRigs(move);
  if (focusFollows && !focusWritten) compiled.channels.focus = followFocus(compiled, subjectAt);
  compiled.source = { recipe: recipe.id, params: values };
  const bad = validateMove(compiled);
  if (bad.length) throw new Error(`recipe ${recipe.id} resolved to an unsound move: ${bad.join("; ")}`);
  return { move: compiled, subjectAt };
}

/**
 * Focus that keeps the subject sharp: a number when the distance never changes, two keys shaped like the
 * position's own when they reproduce the distance within 1e-9 m (checked every quarter frame, or at each sample
 * of a sampled move), else samples.
 */
function followFocus(move, subjectAt) {
  const dist = (t) => Math.hypot(...sub(subjectAt(t), [evaluate(move.channels.x, t), evaluate(move.channels.y, t), evaluate(move.channels.z, t)]));
  const frame = move.fps[1] / move.fps[0];
  const sampled = CHANNELS.map((c) => move.channels[c]).find((ch) => isObj(ch) && ch.samples);
  const step = sampled ? sampled.samples.step : frame;
  // checked where the camera is defined exactly: at its samples when sampled, else every quarter frame
  const every = sampled ? step : frame / 4;
  const checks = Array.from({ length: sampleCount(move.duration, every) }, (_, i) => Math.min(i * every, move.duration));
  const d0 = dist(0);
  if (checks.every((t) => Math.abs(dist(t) - d0) < EPS)) return d0;
  for (const c of ["x", "y", "z"]) {
    const k = move.channels[c].keys;
    if (!k || k.length !== 2) continue;
    const cand = { keys: [{ t: k[0].t, v: dist(k[0].t), out: k[0].out }, { t: k[1].t, v: dist(k[1].t) }] };
    if (checks.every((t) => Math.abs(evaluate(cand, t) - dist(t)) < EPS)) return cand;
  }
  return { samples: { step, v: Array.from({ length: sampleCount(move.duration, step) }, (_, i) => dist(i * step)) } };
}
