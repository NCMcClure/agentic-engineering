// The edit of a film, as two files beside its narrative plan: shots.json (what
// each shot shows, in words, and which beats it serves) and cut.json (which
// part of which shot plays when, with titles, sound and sync points). Pure:
// nothing here reads or writes a file or starts a program. The cut command
// resolves the footage on disk and hands it in; this checks both files against
// the plan, lays out the timeline, builds the one ffmpeg argument list that
// assembles it, measures the assembled frames it is given, draws the stand-in
// card and the title pictures, and writes the hand-off document for an editor.
//
// Findings have a fixed name. An error stops assembly and cannot be kept; a
// warning is a question, kept on purpose by a `keep` entry in cut.json
// ({ warning, id, why }). The names and levels are FINDINGS below.
//
// ffmpeg is only ever given an argument array, never a command line: the
// builder returns words, and nothing joins them for a shell.
import { coverage, covers, checkPlan, unitsOf } from "../../../../lib/narrative-plan.mjs";
import { CELL_H, CELL_W, drawText, wrapText } from "./font.mjs";
import { BG, canvas, DIM, FG } from "./raster.mjs";

export const SCHEMA = 1;
export const SHOT_SIZES = Object.freeze(["extreme-wide", "wide", "full", "medium-wide", "medium", "medium-close", "close", "extreme-close", "insert"]);
export const ANGLES = Object.freeze(["eye", "high", "low", "overhead", "dutch", "over-shoulder", "pov"]);
export const SOURCE_TYPES = Object.freeze(["blender", "unreal", "capture", "figure", "supplied"]);
export const SHOT_STATES = Object.freeze(["draft", "accepted", "dropped"]);
export const FILE_STATUSES = Object.freeze(["draft", "accepted"]);
export const TRANSITIONS = Object.freeze(["cut", "dissolve", "fade"]);
export const AUDIO_ROLES = Object.freeze(["voiceover", "music", "effects"]);
export const PLACES = Object.freeze(["top", "middle", "bottom", "lower-third"]);
export const QUALITIES = Object.freeze(["animatic", "final"]);
export const CODECS = Object.freeze(["h264", "prores"]);

/** Every finding by name: its level, and what it means. Errors stop assembly; warnings may be kept. */
export const FINDINGS = Object.freeze({
  shape: { level: "error", means: "a file breaks its schema" },
  plan: { level: "error", means: "the narrative plan itself fails its check" },
  "beat-unknown": { level: "error", means: "a unit cites a beat the plan does not have, or has retired" },
  "beat-uncovered": { level: "error", means: "a beat of the plan no unit serves (--partial lets it go)" },
  "unit-idle": { level: "error", means: "a shot or clip cites no beat and carries no frame" },
  "shot-unknown": { level: "error", means: "a clip names a shot the shots file does not have, or has dropped" },
  "input-missing": { level: "error", means: "a file a clip, title or sound needs is not on disk" },
  "outside-repo": { level: "error", means: "a supplied file sits outside the repository (--allow-outside lets it in)" },
  "clip-out-of-range": { level: "error", means: "a trim runs past its source, or transitions overlap inside a clip" },
  "shot-unused": { level: "warning", means: "a shot that is not dropped is in no clip" },
  "runtime-off-target": { level: "warning", means: "the film is more than 10 percent off its target, or over the plan's limit" },
  "sync-drift": { level: "warning", means: "a sync point lands further from its picture than its tolerance" },
  "title-unread": { level: "warning", means: "a title is on screen for less than max(1 s, 0.3 s per word)" },
  "title-placeholder": { level: "warning", means: "a title still says lorem, TODO or TBD" },
  "silent-film": { level: "warning", means: "the film runs over 15 s with no sound at all" },
  "jump-cut": { level: "warning", means: "two clips in a row frame the same subject at the same size and angle" },
  "dead-stretch": { level: "warning", means: "over 3 s of assembled frames barely change, outside a hold" },
  "blank-span": { level: "warning", means: "over half a second of flat, empty frames outside a fade" },
  "first-frame-empty": { level: "warning", means: "the film opens on a flat frame without a fade in" },
});
/** The warnings measured from the assembled file, so a keep entry for one is not stale before assembly. */
export const MEASURED = Object.freeze(["dead-stretch", "blank-span", "first-frame-empty"]);

export const THRESHOLDS = Object.freeze({
  runtimeOff: 0.1, // runtime-off-target: the share of format.target the film may be off by
  silentAfter: 15, // silent-film: seconds
  titleFloor: 1, titlePerWord: 0.3, // title-unread: seconds
  deadSeconds: 3, deadDelta: 0.0025, // dead-stretch: seconds, and the mean luma change per cell (0..1) below which a frame counts as unchanged
  blankSeconds: 0.5, blankStd: 0.02, // blank-span and first-frame-empty: seconds, and the luma spread (0..1) below which a frame is flat
});

/** The one sentence a hand-off document opens with. */
export const HANDOFF_HEADING = "Verify every operation below against the connected Resolve MCP server's own tools and skills at run time: none of it was exercised here.";
/** What bit-identity is promised for. */
export const DETERMINISM = "The same inputs give a bit-identical file only on the same ffmpeg build; another build or version may encode differently.";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const text = (v) => typeof v === "string" && v.trim() !== "";
const list = (v) => (Array.isArray(v) ? v : []);
const show = (v) => (v === undefined ? "undefined" : JSON.stringify(v));
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SHOT_ID = /^s\d{3}$/;
const PLACEHOLDER = /\b(?:lorem|ipsum|todo|tbd)\b/i;

/** Seconds as ffmpeg reads them: at most six decimals, no trailing zeros. */
export const secs = (v) => String(Number(Number(v).toFixed(6)));
export const rateOf = (fps) => fps[0] / fps[1];
const words = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

// ---- shape -------------------------------------------------------------------

function closed(record, allowed, label, bad) {
  if (!isObject(record)) { bad(`${label} is not an object`); return false; }
  const extra = Object.keys(record).filter((k) => !allowed.includes(k));
  if (extra.length) bad(`${label}: ${extra.map((k) => `'${k}'`).join(", ")} ${extra.length === 1 ? "is not a key" : "are not keys"} it takes (it takes ${allowed.join(", ")})`);
  return true;
}
const isRate = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n > 0);
const isSize = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 16 && n % 2 === 0);

// schema and plan are the shared checker's (unitsOf); the rest of the head is the film's own
function header(doc, { kind, bad }) {
  if (!text(doc.film) || !ID.test(doc.film)) bad(`${kind}: film ${show(doc.film)} is not a kebab-case name`);
  if (!FILE_STATUSES.includes(doc.status)) bad(`${kind}: status ${show(doc.status)} is not one of ${FILE_STATUSES.join(", ")}`);
}

function shapeOfShots(shots, bad) {
  if (!closed(shots, ["schema", "plan", "film", "status", "format", "shots", "omits", "notes"], "shots.json", bad)) return;
  if (closed(shots.format, ["fps", "size", "target"], "shots.json format", bad)) {
    if (!isRate(shots.format.fps)) bad(`shots.json format.fps ${show(shots.format.fps)} is not [n, d] of whole numbers`);
    if (!isSize(shots.format.size)) bad(`shots.json format.size ${show(shots.format.size)} is not [w, h], even whole numbers of 16 or more`);
    if (shots.format.target !== undefined && !(isNumber(shots.format.target) && shots.format.target > 0)) bad(`shots.json format.target ${show(shots.format.target)} is not seconds above 0`);
  }
  const seen = new Set();
  list(shots.shots).forEach((shot, i) => {
    const label = `shot ${text(shot?.id) ? `'${shot.id}'` : `[${i}]`}`;
    if (!closed(shot, ["id", "beats", "frame", "says", "size", "angle", "lens", "subject", "move", "duration", "source", "state", "hold", "notes"], label, bad)) return;
    if (!SHOT_ID.test(String(shot.id)) || Number(String(shot.id).slice(1)) % 10 !== 0) bad(`${label}: id is 's' and three digits numbered in tens (s010, s020), not ${show(shot.id)}`);
    else if (seen.has(shot.id)) bad(`${label}: the id is used twice`);
    seen.add(shot.id);
    if (!text(shot.says)) bad(`${label}: says is missing (what the shot shows, in words)`);
    if (shot.size !== undefined && !SHOT_SIZES.includes(shot.size)) bad(`${label}: size ${show(shot.size)} is not one of ${SHOT_SIZES.join(", ")}`);
    if (shot.angle !== undefined && !ANGLES.includes(shot.angle)) bad(`${label}: angle ${show(shot.angle)} is not one of ${ANGLES.join(", ")}`);
    if (shot.subject !== undefined && !text(shot.subject)) bad(`${label}: subject is not a word`);
    if (shot.hold !== undefined && typeof shot.hold !== "boolean") bad(`${label}: hold is true or false`);
    if (shot.lens !== undefined && closed(shot.lens, ["focal", "aperture", "sensor"], `${label} lens`, bad)) {
      for (const key of ["focal", "aperture"]) if (shot.lens[key] !== undefined && !(isNumber(shot.lens[key]) && shot.lens[key] > 0)) bad(`${label}: lens.${key} is not a number above 0`);
      if (shot.lens.sensor !== undefined && !(Array.isArray(shot.lens.sensor) && shot.lens.sensor.length === 2 && shot.lens.sensor.every((n) => isNumber(n) && n > 0))) bad(`${label}: lens.sensor is [width, height] in mm`);
    }
    if (shot.move !== undefined && closed(shot.move, ["recipe", "params"], `${label} move`, bad)) {
      if (!text(shot.move.recipe)) bad(`${label}: move.recipe names no recipe`);
      if (shot.move.params !== undefined && !isObject(shot.move.params)) bad(`${label}: move.params is not an object`);
    }
    if (!(isNumber(shot.duration) && shot.duration > 0)) bad(`${label}: duration ${show(shot.duration)} is not seconds above 0`);
    if (!isObject(shot.source) || !SOURCE_TYPES.includes(shot.source.type)) bad(`${label}: source.type is one of ${SOURCE_TYPES.join(", ")}`);
    else if (shot.source.type === "supplied" && !text(shot.source.file)) bad(`${label}: a supplied source names its file, a path inside the repository`);
    if (!SHOT_STATES.includes(shot.state)) bad(`${label}: state ${show(shot.state)} is not one of ${SHOT_STATES.join(", ")}`);
  });
}

function shapeOfCut(cut, bad) {
  if (!closed(cut, ["schema", "plan", "shots", "film", "status", "format", "clips", "titles", "audio", "sync", "keep", "omits", "notes"], "cut.json", bad)) return;
  if (!text(cut.shots)) bad("cut.json: shots names no shots file (the file name beside it, shots.json)");
  if (closed(cut.format, ["fps", "size", "audioRate"], "cut.json format", bad)) {
    if (!isRate(cut.format.fps)) bad(`cut.json format.fps ${show(cut.format.fps)} is not [n, d] of whole numbers`);
    if (!isSize(cut.format.size)) bad(`cut.json format.size ${show(cut.format.size)} is not [w, h], even whole numbers of 16 or more`);
    if (!(Number.isInteger(cut.format.audioRate) && cut.format.audioRate >= 8000)) bad(`cut.json format.audioRate ${show(cut.format.audioRate)} is not a sample rate (48000)`);
  }
  if (!list(cut.clips).length) bad("cut.json: clips is empty: a cut has at least one clip");
  const ids = new Set();
  const unique = (id, label) => { if (ids.has(id)) bad(`${label}: the id '${id}' is used twice in this file`); ids.add(id); };
  list(cut.clips).forEach((clip, i) => {
    const label = `clip ${text(clip?.id) ? `'${clip.id}'` : `[${i}]`}`;
    if (!closed(clip, ["id", "shot", "beats", "frame", "source", "in", "out", "transition", "notes"], label, bad)) return;
    if (!text(clip.id) || !ID.test(clip.id)) bad(`${label}: id is a kebab-case word`); else unique(clip.id, label);
    if (!text(clip.shot)) bad(`${label}: shot names no shot`);
    if (clip.source !== undefined && (!text(clip.source) || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(clip.source))) bad(`${label}: source is preview, final, or a source id`);
    if (!isNumber(clip.in) || clip.in < 0) bad(`${label}: in ${show(clip.in)} is not seconds from 0`);
    if (!isNumber(clip.out) || !(clip.out > (isNumber(clip.in) ? clip.in : 0))) bad(`${label}: out ${show(clip.out)} is not seconds after in`);
    if (clip.transition !== undefined && closed(clip.transition, ["type", "duration"], `${label} transition`, bad)) {
      const t = clip.transition;
      if (!TRANSITIONS.includes(t.type)) bad(`${label}: transition.type is one of ${TRANSITIONS.join(", ")}`);
      else if (t.type !== "cut" && !(isNumber(t.duration) && t.duration > 0)) bad(`${label}: a ${t.type} needs a duration in seconds above 0`);
      if (i === 0 && t.type === "dissolve") bad(`${label}: the first clip has nothing to dissolve from (a fade in from black is type fade)`);
    }
  });
  list(cut.titles).forEach((title, i) => {
    const label = `title ${text(title?.id) ? `'${title.id}'` : `[${i}]`}`;
    if (!closed(title, ["id", "beats", "frame", "text", "image", "clip", "at", "for", "place", "notes"], label, bad)) return;
    if (!text(title.id) || !ID.test(title.id)) bad(`${label}: id is a kebab-case word`); else unique(title.id, label);
    if (!text(title.text)) bad(`${label}: text is missing (what the title says, also what a reader of the cut sees)`);
    if (title.image !== undefined && !text(title.image)) bad(`${label}: image is a path inside the repository`);
    if (title.clip !== undefined && !list(cut.clips).some((c) => c?.id === title.clip)) bad(`${label}: clip '${title.clip}' is not a clip of this cut`);
    if (!isNumber(title.at) || title.at < 0) bad(`${label}: at ${show(title.at)} is not seconds from 0 (from its clip's start when it names one)`);
    if (!(isNumber(title.for) && title.for > 0)) bad(`${label}: for ${show(title.for)} is not seconds above 0`);
    if (title.place !== undefined && !PLACES.includes(title.place)) bad(`${label}: place is one of ${PLACES.join(", ")}`);
  });
  list(cut.audio).forEach((track, i) => {
    const label = `audio ${text(track?.id) ? `'${track.id}'` : `[${i}]`}`;
    if (!closed(track, ["id", "role", "file", "at", "in", "out", "gainDb", "notes"], label, bad)) return;
    if (!text(track.id) || !ID.test(track.id)) bad(`${label}: id is a kebab-case word`); else unique(track.id, label);
    if (!AUDIO_ROLES.includes(track.role)) bad(`${label}: role is one of ${AUDIO_ROLES.join(", ")}`);
    if (!text(track.file)) bad(`${label}: file is a path inside the repository`);
    if (!isNumber(track.at) || track.at < 0) bad(`${label}: at ${show(track.at)} is not seconds from the film's start`);
    if (track.in !== undefined && (!isNumber(track.in) || track.in < 0)) bad(`${label}: in is seconds from 0 in the file`);
    if (track.out !== undefined && !(isNumber(track.out) && track.out > (track.in ?? 0))) bad(`${label}: out is seconds after in`);
    if (track.gainDb !== undefined && !isNumber(track.gainDb)) bad(`${label}: gainDb is a number of decibels`);
  });
  list(cut.sync).forEach((point, i) => {
    const label = `sync ${text(point?.id) ? `'${point.id}'` : `[${i}]`}`;
    if (!closed(point, ["id", "audio", "audioAt", "clip", "clipAt", "toleranceMs", "what"], label, bad)) return;
    if (!text(point.id) || !ID.test(point.id)) bad(`${label}: id is a kebab-case word`); else unique(point.id, label);
    if (!list(cut.audio).some((a) => a?.id === point.audio)) bad(`${label}: audio '${point.audio}' is not a track of this cut`);
    if (!list(cut.clips).some((c) => c?.id === point.clip)) bad(`${label}: clip '${point.clip}' is not a clip of this cut`);
    for (const key of ["audioAt", "clipAt"]) if (!isNumber(point[key]) || point[key] < 0) bad(`${label}: ${key} is seconds from 0`);
    if (!(isNumber(point.toleranceMs) && point.toleranceMs > 0)) bad(`${label}: toleranceMs is milliseconds above 0`);
    if (!text(point.what)) bad(`${label}: what says what should line up (a word on a cut, a door on a slam)`);
  });
  list(cut.keep).forEach((keep, i) => {
    if (!closed(keep, ["warning", "id", "why"], `keep[${i}]`, bad)) return;
    if (!FINDINGS[keep.warning]) bad(`keep[${i}]: '${keep.warning}' is not a finding's name`);
    else if (FINDINGS[keep.warning].level === "error") bad(`keep[${i}]: '${keep.warning}' is an error and cannot be kept: fix it${keep.warning === "beat-uncovered" ? ", or leave the beat out with omits" : ""}`);
    if (!text(keep.id)) bad(`keep[${i}]: id names what the warning is about (a shot, clip, title or sync id, or film)`);
    if (!text(keep.why)) bad(`keep[${i}]: why is the reason it is kept on purpose`);
  });
  if (cut.titles !== undefined && !Array.isArray(cut.titles)) bad("cut.json: titles is a list");
  if (cut.audio !== undefined && !Array.isArray(cut.audio)) bad("cut.json: audio is a list");
  if (cut.sync !== undefined && !Array.isArray(cut.sync)) bad("cut.json: sync is a list");
}

// ---- the timeline ----------------------------------------------------------------

/**
 * Where each clip plays. A dissolve of d into a clip overlaps it with the one before by d; a cut and a fade do
 * not overlap. A fade of d dips through black: the clip before fades out over its last d/2 and this one fades
 * in over its first d/2 (the first clip fades in over all of d).
 * @returns {{ clips: { id: string, shot: string, in: number, out: number, length: number, start: number, end: number, into: { type: string, duration: number }, fadeIn: number, fadeOut: number }[], total: number, joins: { from: string, to: string, type: string, duration: number, at: number }[] }}
 */
export function timeline(cut) {
  const clips = [], joins = [];
  let end = 0;
  list(cut?.clips).forEach((clip, i) => {
    const length = clip.out - clip.in;
    const into = isObject(clip.transition) && TRANSITIONS.includes(clip.transition.type) ? { type: clip.transition.type, duration: clip.transition.type === "cut" ? 0 : clip.transition.duration } : { type: "cut", duration: 0 };
    const start = i > 0 && into.type === "dissolve" ? end - into.duration : end;
    const row = { id: clip.id, shot: clip.shot, in: clip.in, out: clip.out, length, start, end: start + length, into, fadeIn: 0, fadeOut: 0 };
    if (into.type === "fade") {
      row.fadeIn = i === 0 ? into.duration : into.duration / 2;
      if (i > 0) clips[i - 1].fadeOut = into.duration / 2;
    }
    if (i > 0) joins.push({ from: clips[i - 1].id, to: clip.id, type: into.type, duration: into.duration, at: start });
    clips.push(row);
    end = row.end;
  });
  return { clips, total: Number(end.toFixed(6)), joins };
}

/**
 * The two frames a cut sheet shows either side of a join, by frame number in the film: the last frame before the
 * join begins to show and the first after it has gone. A fade dips through black over its duration, half in each
 * clip, so its frames are taken outside both halves: the frame at the join itself is the black middle.
 */
export function joinTiles(join, fps) {
  const frame = (t) => Math.round(t * fps);
  if (join.type === "fade") return { before: frame(join.at - join.duration / 2) - 1, after: frame(join.at + join.duration / 2) };
  return { before: frame(join.at) - 1, after: frame(join.at + join.duration) };
}

/** When a title is on screen, in film seconds: [from, to), the end not included. */
export function titleSpan(title, line) {
  const clip = title.clip ? line.clips.find((c) => c.id === title.clip) : null;
  const from = (clip ? clip.start : 0) + title.at;
  return [from, from + title.for];
}

// ---- the check -----------------------------------------------------------------------

/**
 * Check a shots file and a cut against their plan.
 * @param {{ plan: object, shots: object, cut?: object | null, resolved?: object, partial?: boolean, allowOutside?: boolean }} input
 *   `resolved` is what the command found on disk: { clips: { [id]: { kind, file, duration, outside, audio, rate,
 *   ownSound } }, titles: { [id]: { file, image, exists, outside } }, audio: { [id]: { file, exists, outside } } }.
 *   A clip's `kind` is video, frames, still, card (a stand-in for a missing render, animatic only) or missing;
 *   `duration` is the source's length in seconds, or null when a still or not known; `rate` is the rate a frames
 *   folder was rendered at ("24/1"); `ownSound` says a supplied video carries a sound stream. A title's `image`
 *   is its own picture, `file` the one laid over (the drawn title in an animatic).
 * @returns {{ ok: boolean, clean: boolean, errors: object[], warnings: object[], kept: object[], notes: string[], timeline: object | null, coverage: object }}
 *   `ok`: nothing stops assembly. `clean`: ok, and every warning is kept.
 */
export function checkEdit({ plan, shots, cut = null, resolved = {}, partial = false, allowOutside = false }) {
  const found = [], notes = [];
  const add = (name, id, message) => found.push({ name, level: FINDINGS[name].level, id, message });
  const shape = (message) => add("shape", "file", message);

  for (const error of checkPlan(plan).errors) add("plan", "plan", error);
  header(isObject(shots) ? shots : {}, { kind: "shots.json", bad: shape });
  shapeOfShots(shots, shape);
  if (cut) {
    header(cut, { kind: "cut.json", bad: shape });
    shapeOfCut(cut, shape);
    if (isObject(shots) && text(cut.film) && cut.film !== shots.film) shape(`cut.json: film '${cut.film}' is not the shots file's film '${shots.film}'`);
  }
  const shapeBroken = found.some((f) => f.name === "shape");

  // beats, both ways, through the shared checker: shots (a dropped shot is exempt), then the cut's clips and titles
  const beatsOf = (label, medium, key, units) => {
    const read = unitsOf(medium, { key, plan });
    for (const problem of read.problems) shape(`${label}: ${problem}`);
    const result = coverage(plan, units ?? read.units, { omits: read.omits, citedOnly: partial });
    for (const c of result.unknown) add("beat-unknown", c.unit, `${label}: '${c.unit}' cites beat '${c.beat}', which the plan does not have`);
    for (const c of result.retired) add("beat-unknown", c.unit, `${label}: '${c.unit}' cites beat '${c.beat}', which the plan retired`);
    for (const id of result.idle) add("unit-idle", id, `${label}: '${id}' cites no beat and carries no frame (title, divider, end-card)`);
    for (const omit of result.badOmits) shape(`${label}: omits entry for '${omit.beat}' does not hold (${omit.problem})`);
    if (!partial) for (const beat of result.unserved) add("beat-uncovered", beat, `${label}: no unit serves beat '${beat}' (leave it out on purpose with omits, or run with --partial)`);
    else if (result.unserved.length) notes.push(`${label}: --partial: ${result.unserved.length} beat(s) not served yet: ${result.unserved.join(", ")}`);
    return result;
  };
  const liveShots = list(shots?.shots).filter((s) => isObject(s) && s.state !== "dropped");
  const shotUnits = unitsOf(shots, { key: "shots", plan }).units.filter((u) => liveShots.some((s) => s.id === u.id));
  const result = { shots: beatsOf("shots.json", shots, "shots", shotUnits), cut: null };

  let line = null;
  if (cut) {
    const titleUnits = list(cut.titles).filter((t) => isObject(t) && (list(t.beats).length || t.frame)).map((t) => ({ id: t.id, beats: list(t.beats), frame: t.frame ?? null, seconds: null }));
    const clipUnits = unitsOf(cut, { key: "clips", plan }).units;
    result.cut = beatsOf("cut.json", cut, "clips", [...clipUnits, ...titleUnits]);

    // clips against shots: the same two-way core, shots as the targets
    const both = covers(liveShots.map((s) => s.id), list(cut.clips).filter(isObject).map((c) => ({ id: c.id, beats: text(c.shot) ? [c.shot] : [], frame: "shot" })));
    for (const c of both.unknown) {
      const dropped = list(shots?.shots).some((s) => s?.id === c.beat && s.state === "dropped");
      add("shot-unknown", c.unit, `clip '${c.unit}' plays shot '${c.beat}', which the shots file ${dropped ? "has dropped" : "does not have"}`);
    }
    for (const id of both.unserved) add("shot-unused", id, `shot '${id}' is in no clip (drop it in shots.json, or cut it in)`);

    if (!shapeBroken) {
      // frames are numbered at the rate they were rendered at, which is the shots file's: a cut at another rate converts them
      const made = shots?.format?.fps, plays = cut.format.fps;
      if (isRate(made) && rateOf(made) !== rateOf(plays)) {
        const say = (fps) => `${Number(rateOf(fps).toFixed(3))} fps`;
        notes.push(`[rate-converted] the cut plays at ${say(plays)} and shots.json says its shots were made at ${say(made)}: frames are read at ${say(made)} and converted, so a clip keeps its length and frames are repeated or dropped. Render at the cut's rate, or set the cut's to the shots', to play every frame once.`);
      }
      line = timeline(cut);
      checkClips(cut, line, resolved, { add, notes, allowOutside });
      checkRules(cut, shots, plan, line, resolved, { add });
    }
  }

  // a keep entry turns a warning into a kept one; an entry that matches nothing (and is not measured later) is stale
  const keeps = list(cut?.keep).filter(isObject);
  for (const f of found) {
    if (f.level !== "warning") continue;
    const k = keeps.find((entry) => entry.warning === f.name && entry.id === f.id);
    if (k) f.kept = k.why;
  }
  for (const k of keeps) {
    if (FINDINGS[k.warning]?.level === "warning" && !MEASURED.includes(k.warning) && !found.some((f) => f.name === k.warning && f.id === k.id)) {
      notes.push(`keep entry ${k.warning} for '${k.id}' matches no warning now: remove it`);
    }
  }
  const errors = found.filter((f) => f.level === "error"), warnings = found.filter((f) => f.level === "warning" && !f.kept), kept = found.filter((f) => f.kept);
  return { ok: !errors.length, clean: !errors.length && !warnings.length, errors, warnings, kept, notes, timeline: line, coverage: result };
}

function checkClips(cut, line, resolved, { add, notes, allowOutside }) {
  const fps = rateOf(cut.format.fps);
  line.clips.forEach((row, i) => {
    const r = resolved.clips?.[row.id];
    if (r?.kind === "missing") add("input-missing", row.id, `clip '${row.id}': no render of shot '${row.shot}' is on disk${r?.looked ? ` (looked for ${r.looked})` : ""}`);
    else if (r?.kind === "card") notes.push(`clip '${row.id}': no render of shot '${row.shot}' yet, stood in by a card with its id and what it shows`);
    if (r?.outside && !allowOutside) add("outside-repo", row.id, `clip '${row.id}': the supplied file ${r.file} is outside the repository (--allow-outside lets it in)`);
    if (r?.ownSound) {
      const wav = `${String(r.file).split(/[\\/]/).at(-1).replace(/\.[^.]+$/, "")}.wav`;
      notes.push(`[supplied-sound] clip '${row.id}': the supplied file ${r.file} carries sound, and a clip plays only its picture, so that sound is not in the film. `
        + `To use it, write it out as a WAV (ffmpeg -i ${r.file} -vn ${wav}) and add that file to cut.json's audio as a track whose \`at\` is ${secs(row.start)} and whose \`in\` is ${secs(row.in)} and \`out\` ${secs(row.out)}.`);
    }
    if (r && isNumber(r.duration) && row.out > r.duration + 0.5 / fps) {
      add("clip-out-of-range", row.id, `clip '${row.id}': out ${secs(row.out)} s runs past the end of its source (${secs(r.duration)} s)`);
    }
    const next = line.clips[i + 1];
    const dIn = row.into.type === "dissolve" ? row.into.duration : 0, dOut = next?.into.type === "dissolve" ? next.into.duration : 0;
    if (dIn + dOut >= row.length) add("clip-out-of-range", row.id, `clip '${row.id}' is ${secs(row.length)} s long, and its dissolves (${secs(dIn)} in, ${secs(dOut)} out) need more than that`);
    if (row.fadeIn + row.fadeOut > row.length) add("clip-out-of-range", row.id, `clip '${row.id}' is ${secs(row.length)} s long, shorter than its fades`);
  });
  for (const title of list(cut.titles)) {
    const r = resolved.titles?.[title.id];
    if (title.image && r && !r.exists) add("input-missing", title.id, `title '${title.id}': its image ${title.image} is not on disk`);
    if (title.image && r?.outside && !allowOutside) add("outside-repo", title.id, `title '${title.id}': its image ${r.image ?? title.image} is outside the repository (--allow-outside lets it in)`);
  }
  for (const track of list(cut.audio)) {
    const r = resolved.audio?.[track.id];
    if (r && !r.exists) add("input-missing", track.id, `audio '${track.id}': ${track.file} is not on disk`);
    if (r?.outside && !allowOutside) add("outside-repo", track.id, `audio '${track.id}': ${r.file} is outside the repository`);
  }
}

function checkRules(cut, shots, plan, line, resolved, { add }) {
  const T = THRESHOLDS;
  const target = shots?.format?.target;
  if (isNumber(target) && Math.abs(line.total - target) > T.runtimeOff * target) {
    add("runtime-off-target", "film", `the cut runs ${secs(line.total)} s against a target of ${secs(target)} s (${Math.round(((line.total - target) / target) * 100)} percent)`);
  }
  const limits = isObject(plan?.contract?.limits) ? plan.contract.limits : {};
  const caps = [limits.seconds, isNumber(limits.minutes) ? limits.minutes * 60 : undefined].filter(isNumber);
  if (caps.length && line.total > Math.min(...caps)) add("runtime-off-target", "film", `the cut runs ${secs(line.total)} s, over the plan's limit of ${secs(Math.min(...caps))} s`);

  for (const point of list(cut.sync)) {
    const track = list(cut.audio).find((a) => a.id === point.audio), clip = line.clips.find((c) => c.id === point.clip);
    if (!track || !clip) continue;
    const heard = track.at + (point.audioAt - (track.in ?? 0)), seen = clip.start + (point.clipAt - clip.in);
    const off = (heard - seen) * 1000;
    if (point.clipAt < clip.in || point.clipAt > clip.out) add("sync-drift", point.id, `sync '${point.id}': clipAt ${secs(point.clipAt)} s is outside clip '${clip.id}' (${secs(clip.in)} to ${secs(clip.out)} s), so its picture is never seen`);
    else if (Math.abs(off) > point.toleranceMs) add("sync-drift", point.id, `sync '${point.id}' (${point.what}): heard at ${secs(heard)} s, seen at ${secs(seen)} s, ${Math.round(off)} ms apart (tolerance ${point.toleranceMs} ms; + is the sound late)`);
  }
  for (const title of list(cut.titles)) {
    const need = Math.max(T.titleFloor, T.titlePerWord * words(title.text));
    if (title.for < need) add("title-unread", title.id, `title '${title.id}' is on screen ${secs(title.for)} s; ${words(title.text)} words need ${secs(need)} s`);
    if (PLACEHOLDER.test(title.text)) add("title-placeholder", title.id, `title '${title.id}' still says '${PLACEHOLDER.exec(title.text)[0]}'`);
  }
  const clipSound = line.clips.some((c) => resolved.clips?.[c.id]?.audio);
  if (line.total > T.silentAfter && !list(cut.audio).length && !clipSound) add("silent-film", "film", `the cut runs ${secs(line.total)} s with no sound: no audio track and no clip with its own`);

  const shotOf = (id) => list(shots?.shots).find((s) => s?.id === id);
  for (let i = 1; i < line.clips.length; i++) {
    const a = shotOf(line.clips[i - 1].shot), b = shotOf(line.clips[i].shot), join = line.clips[i].into.type;
    if (!a || !b || join === "fade") continue;
    const sameSubject = a.id === b.id || (text(a.subject) && a.subject === b.subject);
    if (sameSubject && a.size === b.size && a.angle === b.angle) {
      add("jump-cut", line.clips[i].id, `clips '${line.clips[i - 1].id}' and '${line.clips[i].id}' frame ${a.subject ? `'${a.subject}'` : "the same shot"} at the same size${a.size ? ` (${a.size})` : ""} and angle${a.angle ? ` (${a.angle})` : ""}: change one, or put something between them`);
    }
  }
}

// ---- measured after assembly ------------------------------------------------------------

/**
 * Warnings read off the assembled frames. `frames` is one entry per frame in order: { sig } (a luma grid, values
 * 0..1) and { std } (the frame's luma spread, 0..1). A shot marked `hold`, and in an animatic a still or a card,
 * may sit still; a fade may go flat.
 * @returns {{ name: string, level: string, id: string, message: string }[]}
 */
export function measureFindings({ frames, fps, line, shots, resolved = {}, quality = "final" }) {
  const T = THRESHOLDS, out = [];
  const add = (name, id, message) => out.push({ name, level: FINDINGS[name].level, id, message });
  const clipAt = (t) => [...line.clips].reverse().find((c) => t >= c.start - 1e-9) ?? line.clips[0];
  const holds = (c) => {
    const shot = list(shots?.shots).find((s) => s?.id === c.shot), kind = resolved.clips?.[c.id]?.kind;
    return shot?.hold === true || (quality === "animatic" && (kind === "still" || kind === "card"));
  };
  const inFade = (t) => line.clips.some((c) => (c.fadeIn && t >= c.start && t <= c.start + c.fadeIn) || (c.fadeOut && t >= c.end - c.fadeOut && t <= c.end));
  const delta = (a, b) => { let s = 0; for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]); return s / a.length; };

  // runs of frames: unchanged (outside holds) and flat (outside fades)
  const runs = (test, minSeconds, name, say) => {
    let from = null;
    const close = (to) => {
      if (from === null) return;
      const seconds = (to - from) / fps;
      if (seconds > minSeconds) add(name, clipAt(from / fps).id, say(from / fps, to / fps, seconds));
      from = null;
    };
    for (let n = 0; n < frames.length; n++) {
      if (test(n)) { if (from === null) from = n; } else close(n);
    }
    close(frames.length);
  };
  runs((n) => n > 0 && delta(frames[n].sig, frames[n - 1].sig) < T.deadDelta && !holds(clipAt(n / fps)), T.deadSeconds, "dead-stretch",
    (a, b, s) => `from ${secs(a.toFixed(2))} to ${secs(b.toFixed(2))} s (${s.toFixed(1)} s) the picture barely changes; mark the shot hold if that is the point`);
  runs((n) => frames[n].std < T.blankStd && !inFade(n / fps), T.blankSeconds, "blank-span",
    (a, b, s) => `from ${secs(a.toFixed(2))} to ${secs(b.toFixed(2))} s (${s.toFixed(1)} s) the frames are flat and empty`);
  if (frames.length && frames[0].std < T.blankStd && !(line.clips[0]?.fadeIn > 0)) add("first-frame-empty", "film", "the first frame is flat and empty, and the first clip does not fade in");
  return out;
}

// ---- pictures: the stand-in card and the titles ------------------------------------------------

/** A flat frame carrying the shot's id and what it shows, in the area's bitmap font, for a render not made yet. */
export function drawCard([width, height], { shot, says, note = "" }) {
  const img = canvas(width, height, BG);
  const big = Math.max(3, Math.floor(height / 60)), small = Math.max(2, Math.floor(height / 180));
  const margin = Math.round(width * 0.06);
  let y = Math.round(height * 0.12);
  drawText(img, margin, y, shot, FG, big);
  y += CELL_H * big + Math.round(height * 0.05);
  for (const lineText of wrapText(says, width - 2 * margin, small)) {
    if (y + CELL_H * small > height - margin) break;
    drawText(img, margin, y, lineText, FG, small);
    y += (CELL_H + 3) * small;
  }
  if (note) drawText(img, margin, height - margin - CELL_H * small, note, DIM, small);
  return img;
}

/**
 * A title as an RGBA picture: its text in the bitmap font on a dark box at partial opacity, at most 80 percent of
 * the frame's width. Returns { width, height, channels: 4, data }.
 */
export function drawTitle(textValue, [frameWidth, frameHeight]) {
  const scale = Math.max(2, Math.floor(frameHeight / 135)), pad = 2 * scale * 2;
  const lines = wrapText(textValue, Math.floor(frameWidth * 0.8) - 2 * pad, scale);
  const width = Math.min(frameWidth, Math.max(...lines.map((l) => l.length)) * CELL_W * scale + 2 * pad);
  const lineH = (CELL_H + 2) * scale, height = Math.min(frameHeight, lines.length * lineH + 2 * pad);
  const rgb = canvas(width, height, [0, 0, 0]);
  lines.forEach((l, k) => drawText(rgb, pad + Math.floor((width - 2 * pad - l.length * CELL_W * scale) / 2), pad + k * lineH, l, FG, scale));
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const ink = rgb.data[i * 3] > 0;
    data.set([rgb.data[i * 3], rgb.data[i * 3 + 1], rgb.data[i * 3 + 2], ink ? 255 : 170], i * 4);
  }
  return { width, height, channels: 4, data };
}

// ---- the ffmpeg argument list ---------------------------------------------------------------

const ENCODE = {
  h264: { ext: ".mp4", pix: "yuv420p", video: (q) => ["-c:v", "libx264", "-preset", q === "final" ? "slow" : "veryfast", "-crf", q === "final" ? "16" : "23", "-pix_fmt", "yuv420p"], audio: ["-c:a", "aac", "-b:a", "192k"] },
  prores: { ext: ".mov", pix: "yuv422p10le", video: () => ["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le"], audio: ["-c:a", "pcm_s16le"] },
};
export const extensionFor = (codec) => ENCODE[codec].ext;

const Y_OF = { top: "main_h*0.08", middle: "(main_h-overlay_h)/2", bottom: "main_h-overlay_h-main_h*0.08", "lower-third": "main_h*0.7" };

/**
 * The one ffmpeg argument list that assembles a cut, and its filter graph, without running anything.
 * `resolved` is as checkEdit takes it, with each clip's `file` (a card and a still are pictures held for the
 * clip's length; frames is a folder of %06d.png starting at `start`, read at its own `rate`); `titles[id].file` is the picture to lay
 * over (the drawn title, or the title's own image); `mute` lists audio roles left out.
 * @returns {{ args: string[], graph: string, inputs: { file: string, role: string, id: string }[], line: object }}
 */
export function buildAssembly(cut, resolved, { out, quality = "animatic", codec = "h264", mute = [] } = {}) {
  const line = timeline(cut);
  const enc = ENCODE[codec];
  const [W, H] = cut.format.size, F = `${cut.format.fps[0]}/${cut.format.fps[1]}`, RATE = cut.format.audioRate, T = secs(line.total);
  const args = ["-hide_banner", "-nostdin", "-y", "-v", "error", "-filter_complex_threads", "1"];
  const inputs = [], graph = [];
  const input = (pre, file, role, id) => { args.push(...pre, "-i", file); inputs.push({ file, role, id }); return inputs.length - 1; };

  // pictures: one chain per clip, every clip brought to the cut's rate, size and pixels
  line.clips.forEach((row, k) => {
    const r = resolved.clips[row.id];
    let at;
    if (r.kind === "still" || r.kind === "card") at = input(["-loop", "1", "-framerate", F, "-t", secs(row.out)], r.file, "clip", row.id);
    // frames play at the rate they were rendered at; the fps filter below then brings them to the cut's
    else if (r.kind === "frames") at = input(["-framerate", r.rate ?? F, "-start_number", String(r.start ?? 0)], r.pattern ?? r.file, "clip", row.id);
    else at = input([], r.file, "clip", row.id);
    const chain = [`trim=start=${secs(row.in)}:end=${secs(row.out)}`, "setpts=PTS-STARTPTS", `fps=${F}`,
      `scale=${W}:${H}:force_original_aspect_ratio=decrease`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`, "setsar=1", `format=${enc.pix}`];
    if (row.fadeIn) chain.push(`fade=t=in:st=0:d=${secs(row.fadeIn)}`);
    if (row.fadeOut) chain.push(`fade=t=out:st=${secs(row.length - row.fadeOut)}:d=${secs(row.fadeOut)}`);
    chain.push("settb=AVTB"); // concat hands on the default time base, and xfade refuses two inputs whose bases differ
    graph.push(`[${at}:v]${chain.join(",")}[v${k}]`);
  });

  // joins: runs of cuts and fades through concat, then dissolves between the runs through chained xfade
  const runs = [];
  line.clips.forEach((row, k) => {
    if (k === 0 || row.into.type === "dissolve") runs.push({ clips: [k], into: row.into, length: row.length });
    else { runs.at(-1).clips.push(k); runs.at(-1).length += row.length; }
  });
  const runLabel = runs.map((run, r) => {
    if (run.clips.length === 1) return `v${run.clips[0]}`;
    graph.push(`${run.clips.map((k) => `[v${k}]`).join("")}concat=n=${run.clips.length}:v=1:a=0[r${r}]`);
    return `r${r}`;
  });
  let label = runLabel[0], made = runs[0].length;
  for (let r = 1; r < runs.length; r++) {
    const d = runs[r].into.duration, offset = made - d;
    graph.push(`[${label}][${runLabel[r]}]xfade=transition=fade:duration=${secs(d)}:offset=${secs(offset)}[x${r}]`);
    label = `x${r}`;
    made = offset + runs[r].length;
  }

  // titles: a picture laid over from its start up to, and not on, its end (between() would hold it one frame longer); no drawtext, so no font file is needed
  list(cut.titles).forEach((title, k) => {
    const [from, to] = titleSpan(title, line);
    const at = input(["-loop", "1", "-framerate", F, "-t", T], resolved.titles[title.id].file, "title", title.id);
    graph.push(`[${label}][${at}:v]overlay=x=(main_w-overlay_w)/2:y=${Y_OF[title.place ?? "middle"]}:enable='gte(t,${secs(from)})*lt(t,${secs(to)})'[t${k}]`);
    label = `t${k}`;
  });
  graph.push(`[${label}]format=${enc.pix}[vout]`);

  // sound: a silent bed the film's length, each clip's own sound and each track placed on it, mixed without normalising
  const fmt = `aresample=${RATE},aformat=sample_fmts=fltp:channel_layouts=stereo`;
  const parts = [];
  graph.push(`anullsrc=r=${RATE}:cl=stereo,atrim=end=${T},${"aformat=sample_fmts=fltp:channel_layouts=stereo"}[abed]`);
  line.clips.forEach((row, k) => {
    const sound = resolved.clips[row.id].audio;
    if (!sound) return; // a clip with no sound of its own contributes the bed's silence
    const at = input([], sound, "clip-audio", row.id);
    graph.push(`[${at}:a]atrim=start=${secs(row.in)}:end=${secs(row.out)},asetpts=PTS-STARTPTS,${fmt},adelay=delays=${Math.round(row.start * RATE)}S:all=1[c${k}]`);
    parts.push(`[c${k}]`);
  });
  list(cut.audio).filter((track) => !mute.includes(track.role)).forEach((track, k) => {
    const at = input([], resolved.audio[track.id].file, "audio", track.id);
    const trim = `atrim=start=${secs(track.in ?? 0)}${track.out !== undefined ? `:end=${secs(track.out)}` : ""}`;
    graph.push(`[${at}:a]${trim},asetpts=PTS-STARTPTS,${fmt},adelay=delays=${Math.round(track.at * RATE)}S:all=1,volume=${secs(track.gainDb ?? 0)}dB[a${k}]`);
    parts.push(`[a${k}]`);
  });
  graph.push(parts.length ? `[abed]${parts.join("")}amix=inputs=${parts.length + 1}:duration=first:dropout_transition=0:normalize=0[aout]` : "[abed]anull[aout]");

  const joined = graph.join(";\n");
  args.push("-filter_complex", joined, "-map", "[vout]", "-map", "[aout]", ...enc.video(quality), "-threads", "1", ...enc.audio, "-ar", String(RATE), "-ac", "2",
    "-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1", "-map_chapters", "-1", "-t", T, out);
  return { args, graph: joined, inputs, line };
}

// ---- the hand-off to an editor ---------------------------------------------------------------

/**
 * The operations that rebuild the cut in DaVinci Resolve, as a document and as data. Each operation names the
 * general scripting concept it maps to; none names a tool, since the connected server's own tools decide that.
 * Paths are as given in `media` (repo-relative where the footage is in the repo).
 * @returns {{ heading: string, operations: object[], text: string }}
 */
export function handoff({ cut, plan, resolved, line = timeline(cut), media = {} }) {
  const fps = rateOf(cut.format.fps), frame = (t) => Math.round(t * fps);
  const ops = [];
  const op = (concept, what, detail) => ops.push({ concept, what, ...detail });
  const fileOf = (id) => media[id] ?? resolved.clips?.[id]?.file ?? null;

  op("create timeline", `timeline '${cut.film}'`, { fps: `${cut.format.fps[0]}/${cut.format.fps[1]}`, size: cut.format.size, audioRate: cut.format.audioRate, frames: frame(line.total), seconds: line.total });
  const imported = new Set();
  for (const row of line.clips) {
    const file = fileOf(row.id);
    if (file && !imported.has(file)) { imported.add(file); op("import media", file, { kind: resolved.clips?.[row.id]?.kind ?? "video", for: `shot ${row.shot}` }); }
  }
  for (const track of list(cut.audio)) if (!imported.has(track.file)) { imported.add(track.file); op("import media", track.file, { kind: "audio", for: track.role }); }
  for (const title of list(cut.titles)) if (title.image && !imported.has(title.image)) { imported.add(title.image); op("import media", title.image, { kind: "title image", for: `title ${title.id}` }); }

  for (const row of line.clips) {
    op("append clips", `clip ${row.id} (shot ${row.shot})`, { track: "V1", media: fileOf(row.id), sourceIn: frame(row.in), sourceOut: frame(row.out), recordIn: frame(row.start), recordOut: frame(row.end) });
  }
  for (const join of line.joins.filter((j) => j.type !== "cut")) {
    op("append clips", `${join.type} into ${join.to}`, { transition: join.type === "dissolve" ? "cross dissolve" : "dip to black", frames: frame(join.duration), at: frame(join.at), note: "a transition has no general scripting call: place it by hand or through the server's own tool" });
  }
  for (const title of list(cut.titles)) {
    const [from, to] = titleSpan(title, line);
    op("append clips", `title ${title.id}`, { track: "V2", text: title.text, image: title.image ?? null, recordIn: frame(from), recordOut: frame(to), place: title.place ?? "middle" });
  }
  list(cut.audio).forEach((track, k) => {
    op("append clips", `audio ${track.id} (${track.role})`, { track: `A${k + 1}`, media: track.file, sourceIn: frame(track.in ?? 0), sourceOut: track.out !== undefined ? frame(track.out) : null, recordIn: frame(track.at), gainDb: track.gainDb ?? 0 });
  });
  for (const beat of list(plan?.beats)) {
    const clip = line.clips.find((c) => list(cut.clips.find((x) => x.id === c.id)?.beats).includes(beat.id));
    const title = !clip && list(cut.titles).find((t) => list(t.beats).includes(beat.id));
    const at = clip ? clip.start : title ? titleSpan(title, line)[0] : null;
    if (at === null) continue;
    op("add marker", beat.id, { name: beat.id, frame: frame(at), note: beat.summary ?? "" });
  }
  op("add render job", `render '${cut.film}'`, { range: [0, frame(line.total)], note: "render settings are the person's: format and codec are not set here" });

  const describe = (o) => {
    const { concept, what, ...rest } = o;
    const detail = Object.entries(rest).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => `${k} ${Array.isArray(v) ? v.join("x") : v}`).join(", ");
    return `- [${concept}] ${what}${detail ? `: ${detail}` : ""}`;
  };
  const sections = [["Timeline settings", ["create timeline"]], ["Media to import", ["import media"]], ["Clips, transitions, titles and audio", ["append clips"]], ["Markers, one per beat", ["add marker"]], ["Render", ["add render job"]]];
  const textOut = [
    HANDOFF_HEADING, "",
    `Film '${cut.film}' from plan '${cut.plan}' and ${cut.shots}: ${line.clips.length} clips, ${secs(line.total)} s at ${cut.format.fps[0]}/${cut.format.fps[1]} fps. Frames count from 0 at the timeline's start; source frames from 0 at each file's start. Paths are from the repository's root.`,
    ...sections.flatMap(([title, concepts]) => ["", `## ${title}`, "", ...ops.filter((o) => concepts.includes(o.concept)).map(describe)]),
    "", `Markers are named by beat id, so the binding to ${plan?.name ? `plan '${plan.name}'` : "the plan"} survives in the editor. Shots without a render: ${line.clips.filter((c) => resolved.clips?.[c.id]?.kind === "card").map((c) => c.shot).join(", ") || "none"}.`,
  ].join("\n");
  return { heading: HANDOFF_HEADING, operations: ops, text: textOut + "\n" };
}
