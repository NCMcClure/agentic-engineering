// The edit of a film: shots.json and cut.json checked against their narrative
// plan (coverage both ways through the shared checker, and each named warning),
// the timeline and its chained dissolves, the one ffmpeg argument list,
// the measured warnings, the stand-in card and the titles, the hand-off for
// Resolve, and the command on a repo made in the test: a dry run writes
// nothing, a file outside the repo is refused, and one real encode of two tiny
// clips with a dissolve, skipped when ffmpeg is missing.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { PLUGIN, runNode, squareFrame, tempDir, write } from "./design-fixtures.mjs";

import { accept, checkPlan, skeleton } from "../../../plugins/agentic-engineering/lib/narrative-plan.mjs";
import {
  buildAssembly, checkEdit, drawCard, drawTitle, FINDINGS, HANDOFF_HEADING, handoff, joinTiles, measureFindings, MEASURED, timeline,
} from "../../../plugins/agentic-engineering/skills/design/scripts/lib/cut.mjs";
import { encodePng } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/png.mjs";
import { probe } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/ffmpeg.mjs";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
const ENV = { PL_DIR: "", PL_SHOTS_DIR: "", PL_FFMPEG: "", PL_FFPROBE: "" };
const SCRIPTS = path.join(PLUGIN, "scripts");
const ON = "2026-12-01";

// ---- factories -----------------------------------------------------------------------------

/** A light answer-first plan, filled in and accepted: beats 'answer' and 'support'. */
function makePlan(name = "launch-film") {
  const plan = skeleton({ light: true });
  plan.name = name;
  plan.title = "Launch film";
  Object.assign(plan.contract, { audience: "People new to the tool", change: "They try it once", message: "The tool saves an hour a day.", context: "watched" });
  plan.beats[0].summary = "The tool saves an hour a day.";
  plan.beats[1].summary = "One team halved its build time with it.";
  return accept(plan, ["contract", "plan"], { on: ON }).plan;
}

const shot = (id, beats, more = {}) => ({ id, beats, says: `What ${id} shows`, size: "wide", angle: "eye", subject: `subject-${id}`, duration: 3, source: { type: "figure" }, state: "accepted", ...more });

function makeShots(edit) {
  const shots = {
    schema: 1, plan: "launch-film", film: "launch-film", status: "draft", format: { fps: [24, 1], size: [320, 180], target: 6.25 },
    shots: [shot("s010", ["answer"]), shot("s020", ["support"], { size: "close" }), shot("s030", ["answer"], { size: "medium" })],
  };
  edit?.(shots);
  return shots;
}

function makeCut(edit) {
  const cut = {
    schema: 1, plan: "launch-film", shots: "shots.json", film: "launch-film", status: "draft", format: { fps: [24, 1], size: [320, 180], audioRate: 48000 },
    clips: [
      { id: "c1", shot: "s010", beats: ["answer"], source: "preview", in: 1, out: 3 },
      { id: "c2", shot: "s020", beats: ["support"], source: "preview", in: 0, out: 3, transition: { type: "dissolve", duration: 0.5 } },
      { id: "c3", shot: "s030", beats: ["answer"], source: "preview", in: 0, out: 1.5, transition: { type: "dissolve", duration: 0.25 } },
    ],
    titles: [{ id: "t1", text: "Launch day", clip: "c1", at: 0.25, for: 1.5, place: "lower-third" }],
    audio: [{ id: "a1", role: "music", file: "media/bed.wav", at: 0, gainDb: -6 }],
    sync: [],
  };
  edit?.(cut);
  return cut;
}

/** What the command would find on disk: a video, a still and a stand-in card, a drawn title, one sound. */
const makeResolved = () => ({
  clips: {
    c1: { kind: "video", file: "shots/launch-film__s010/preview.mp4", duration: 10, audio: null },
    c2: { kind: "still", file: "shots/launch-film__s020/preview.png", duration: null, audio: null },
    c3: { kind: "card", file: "runs/video/launch-film/cards/s030.png", duration: null, audio: null, card: { shot: "s030", says: "What s030 shows" } },
  },
  titles: { t1: { file: "runs/video/launch-film/titles/t1.png", drawn: true, exists: true, outside: false } },
  audio: { a1: { file: "media/bed.wav", exists: true, outside: false } },
});

const run = (over = {}) => checkEdit({ plan: makePlan(), shots: makeShots(), cut: makeCut(), resolved: makeResolved(), ...over });
const names = (list) => list.map((f) => `${f.name}:${f.id}`);
const has = (list, name, id) => assert.ok(list.some((f) => f.name === name && (id === undefined || f.id === id)), `expected ${name}${id ? `:${id}` : ""} in ${JSON.stringify(names(list))}`);
const lacks = (list, name) => assert.ok(!list.some((f) => f.name === name), `did not expect ${name} in ${JSON.stringify(names(list))}`);

// ---- the plan and coverage -------------------------------------------------------------------

test("the factories are clean: the plan passes its own check, and the edit has no finding", () => {
  assert.deepEqual(checkPlan(makePlan()).errors, []);
  const r = run();
  assert.deepEqual([names(r.errors), names(r.warnings), names(r.kept)], [[], [], []]);
  assert.equal(r.ok, true);
  assert.equal(r.clean, true);
  assert.ok(r.notes.some((n) => /c3.*stood in by a card/.test(n)), "a card is said, not hidden");
});

test("beats both ways: an unknown beat, an uncovered one, an idle clip; --partial lets the uncovered go but not the unknown", () => {
  const unknown = run({ cut: makeCut((c) => { c.clips[1].beats = ["support", "no-such-beat"]; }) });
  has(unknown.errors, "beat-unknown", "c2");
  const uncovered = run({ cut: makeCut((c) => { c.clips[1].beats = ["answer"]; }) });
  has(uncovered.errors, "beat-uncovered", "support");
  assert.equal(uncovered.ok, false);
  const idle = run({ cut: makeCut((c) => { c.clips[1].beats = []; }) });
  has(idle.errors, "unit-idle", "c2");

  const partial = run({ cut: makeCut((c) => { c.clips[1].beats = ["answer"]; }), partial: true });
  lacks(partial.errors, "beat-uncovered");
  assert.ok(partial.notes.some((n) => /--partial.*support/.test(n)));
  const partialUnknown = run({ cut: makeCut((c) => { c.clips[1].beats = ["no-such-beat"]; }), partial: true });
  has(partialUnknown.errors, "beat-unknown", "c2");

  const omitted = run({ cut: makeCut((c) => { c.clips[1].beats = ["answer"]; c.omits = [{ beat: "support", why: "said in the voiceover" }]; }) });
  lacks(omitted.errors, "beat-uncovered");
});

test("shots: a dropped shot is exempt from coverage, and a clip of it is an unknown shot", () => {
  const shots = makeShots((s) => { s.shots.push(shot("s040", ["no-such-beat"], { state: "dropped" })); });
  const r = checkEdit({ plan: makePlan(), shots, cut: makeCut(), resolved: makeResolved() });
  lacks(r.errors, "beat-unknown");
  lacks(r.warnings, "shot-unused");
  const played = checkEdit({ plan: makePlan(), shots, cut: makeCut((c) => { c.clips[2].shot = "s040"; }), resolved: makeResolved() });
  has(played.errors, "shot-unknown", "c3");
  assert.match(played.errors.find((f) => f.name === "shot-unknown").message, /dropped/);
  const lost = run({ shots: makeShots((s) => { s.shots[0].beats = ["gone-beat"]; }) });
  has(lost.errors, "beat-unknown", "s010");
});

test("shape: ids in tens, closed keys, a supplied shot names its file, the plan name must match", () => {
  const bad = run({ shots: makeShots((s) => { s.shots[0].id = "s011"; s.shots[1].colour = "red"; s.shots[2].source = { type: "supplied" }; }) });
  const text = bad.errors.filter((f) => f.name === "shape").map((f) => f.message).join("\n");
  assert.match(text, /numbered in tens/);
  assert.match(text, /'colour' is not a key/);
  assert.match(text, /supplied source names its file/);
  const other = run({ cut: makeCut((c) => { c.plan = "other-plan"; }) });
  assert.ok(other.errors.some((f) => f.name === "shape" && /other-plan/.test(f.message)));
  const keepError = run({ cut: makeCut((c) => { c.keep = [{ warning: "beat-unknown", id: "c1", why: "no" }]; }) });
  assert.ok(keepError.errors.some((f) => /cannot be kept/.test(f.message)));
});

// ---- each named warning --------------------------------------------------------------------

test("every name in FINDINGS has a level, and the measured ones are warnings", () => {
  for (const [name, f] of Object.entries(FINDINGS)) assert.ok(["error", "warning"].includes(f.level), name);
  for (const name of MEASURED) assert.equal(FINDINGS[name].level, "warning");
  for (const name of ["beat-unknown", "beat-uncovered", "input-missing", "clip-out-of-range"]) assert.equal(FINDINGS[name].level, "error", name);
});

test("shot-unused, clip-out-of-range, input-missing, outside-repo", () => {
  has(run({ shots: makeShots((s) => { s.shots.push(shot("s040", ["support"])); }) }).warnings, "shot-unused", "s040");
  has(run({ cut: makeCut((c) => { c.clips[0].out = 12; }) }).errors, "clip-out-of-range", "c1");
  has(run({ cut: makeCut((c) => { c.clips[1].out = 0.7; }) }).errors, "clip-out-of-range", "c2"); // its two dissolves need 0.75 s
  const res = makeResolved();
  res.clips.c2 = { kind: "missing", looked: "frames/final/" };
  has(run({ resolved: res }).errors, "input-missing", "c2");
  const away = makeResolved();
  away.clips.c1.outside = true;
  has(run({ resolved: away }).errors, "outside-repo", "c1");
  lacks(run({ resolved: away, allowOutside: true }).errors, "outside-repo");
  const noSound = makeResolved();
  noSound.audio.a1.exists = false;
  has(run({ resolved: noSound }).errors, "input-missing", "a1");
});

test("runtime-off-target: over 10 percent off the target, or over the plan's limit", () => {
  has(run({ shots: makeShots((s) => { s.format.target = 10; }) }).warnings, "runtime-off-target", "film");
  lacks(run({ shots: makeShots((s) => { s.format.target = 6.25; }) }).warnings, "runtime-off-target"); // 5.75 s is 8 percent under
  const plan = makePlan();
  plan.contract.limits = { seconds: 5 };
  has(checkEdit({ plan, shots: makeShots(), cut: makeCut(), resolved: makeResolved() }).warnings, "runtime-off-target");
});

test("sync-drift by arithmetic: the sound's place against the picture's, in ms, against the tolerance", () => {
  // clip c2 starts at 1.5 s and plays its source from 0, so its 1.0 s is film 2.5 s; the track starts at 0
  const at = (audioAt) => run({ cut: makeCut((c) => { c.sync = [{ id: "door", audio: "a1", audioAt, clip: "c2", clipAt: 1, toleranceMs: 40, what: "the door shuts" }]; }) });
  lacks(at(2.52).warnings, "sync-drift");
  has(at(2.6).warnings, "sync-drift", "door");
  assert.match(at(2.6).warnings[0].message, /100 ms apart/);
});

test("title-unread, title-placeholder (whole words only), silent-film, jump-cut", () => {
  has(run({ cut: makeCut((c) => { c.titles[0].text = "One two three four five six seven"; }) }).warnings, "title-unread", "t1"); // 7 words need 2.1 s
  has(run({ cut: makeCut((c) => { c.titles[0].for = 0.8; }) }).warnings, "title-unread", "t1"); // the floor is 1 s
  has(run({ cut: makeCut((c) => { c.titles[0].text = "TODO name"; }) }).warnings, "title-placeholder", "t1");
  lacks(run({ cut: makeCut((c) => { c.titles[0].text = "Todos santos"; }) }).warnings, "title-placeholder");

  const long = (c) => { c.audio = []; c.clips[0].out = 9; c.clips[1].out = 9; };
  const shots = makeShots((s) => { s.format.target = 18; });
  const res = makeResolved();
  res.clips.c1.duration = 20;
  has(checkEdit({ plan: makePlan(), shots, cut: makeCut(long), resolved: res }).warnings, "silent-film", "film");
  res.clips.c2.audio = "shots/launch-film__s020/preview.wav";
  lacks(checkEdit({ plan: makePlan(), shots, cut: makeCut(long), resolved: res }).warnings, "silent-film");

  const same = makeShots((s) => { s.shots[1] = { ...s.shots[1], subject: "subject-s010", size: "wide" }; });
  has(run({ shots: same }).warnings, "jump-cut", "c2");
  lacks(run({ shots: same, cut: makeCut((c) => { c.clips[1].transition = { type: "fade", duration: 0.5 }; }) }).warnings, "jump-cut");
});

test("a kept warning is reported as kept and does not fail; a keep that matches nothing is noted", () => {
  const off = makeShots((s) => { s.format.target = 10; });
  const kept = run({ shots: off, cut: makeCut((c) => { c.keep = [{ warning: "runtime-off-target", id: "film", why: "the teaser is short on purpose" }]; }) });
  lacks(kept.warnings, "runtime-off-target");
  assert.deepEqual(kept.kept.map((f) => [f.name, f.kept]), [["runtime-off-target", "the teaser is short on purpose"]]);
  assert.equal(kept.clean, true);
  const stale = run({ cut: makeCut((c) => { c.keep = [{ warning: "jump-cut", id: "c2", why: "old" }, { warning: "dead-stretch", id: "c1", why: "measured later" }]; }) });
  assert.ok(stale.notes.some((n) => /jump-cut for 'c2' matches no warning/.test(n)));
  assert.ok(!stale.notes.some((n) => /dead-stretch/.test(n)), "a measured warning cannot be stale before assembly");
});

test("measured: dead-stretch outside a hold, blank-span outside a fade, first-frame-empty without a fade in", () => {
  const fps = 10;
  const still = (n, v = 0.5) => Array.from({ length: n }, () => ({ sig: new Float64Array(16).fill(v), std: 0.2 }));
  const moving = (n) => Array.from({ length: n }, (_, k) => ({ sig: new Float64Array(16).fill((k % 10) / 10), std: 0.2 }));
  const line = timeline({ clips: [{ id: "c1", shot: "s010", in: 0, out: 5 }, { id: "c2", shot: "s020", in: 0, out: 2 }] });
  const shots = makeShots();
  const dead = measureFindings({ frames: [...still(45), ...moving(25)], fps, line, shots });
  assert.deepEqual(names(dead), ["dead-stretch:c1"]);
  const held = makeShots((s) => { s.shots[0].hold = true; });
  assert.deepEqual(measureFindings({ frames: [...still(45), ...moving(25)], fps, line, shots: held }), []);
  assert.deepEqual(measureFindings({ frames: [...still(45), ...moving(25)], fps, line, shots, resolved: { clips: { c1: { kind: "still" } } }, quality: "animatic" }), [], "a still in an animatic may sit still");

  const blank = (n) => Array.from({ length: n }, (_, k) => ({ sig: new Float64Array(16).fill(k / 100), std: 0.001 }));
  assert.deepEqual(names(measureFindings({ frames: [...moving(20), ...blank(8), ...moving(42)], fps, line, shots })), ["blank-span:c1"]);
  assert.deepEqual(names(measureFindings({ frames: [...blank(3), ...moving(67)], fps, line, shots })), ["first-frame-empty:film"]);
  const faded = timeline({ clips: [{ id: "c1", shot: "s010", in: 0, out: 5, transition: { type: "fade", duration: 1 } }, { id: "c2", shot: "s020", in: 0, out: 2 }] });
  assert.deepEqual(measureFindings({ frames: [...blank(8), ...moving(62)], fps, line: faded, shots }), [], "a fade in from black is meant");
});

// ---- the timeline and the ffmpeg arguments --------------------------------------------------------

test("chained xfade offsets are right for unequal clip lengths", () => {
  const line = timeline(makeCut());
  assert.deepEqual(line.clips.map((c) => [c.id, c.start, c.end]), [["c1", 0, 2], ["c2", 1.5, 4.5], ["c3", 4.25, 5.75]]);
  assert.equal(line.total, 5.75);
  const { graph } = buildAssembly(makeCut(), makeResolved(), { out: "film.mp4" });
  assert.match(graph, /xfade=transition=fade:duration=0\.5:offset=1\.5\[x1\]/);
  assert.match(graph, /xfade=transition=fade:duration=0\.25:offset=4\.25\[x2\]/);
  // a cut inside a run of clips goes through concat, and the dissolve after it counts the whole run
  const mixed = makeCut((c) => { c.clips[1].transition = { type: "cut" }; c.clips.push({ id: "c4", shot: "s010", beats: ["answer"], in: 0, out: 1, transition: { type: "dissolve", duration: 0.4 } }); });
  const res = makeResolved();
  res.clips.c4 = { kind: "video", file: "shots/launch-film__s010/preview.mp4", duration: 10, audio: null };
  const g2 = buildAssembly(mixed, res, { out: "film.mp4" }).graph;
  assert.match(g2, /\[v0\]\[v1\]concat=n=2:v=1:a=0\[r0\]/);
  assert.match(g2, /xfade=transition=fade:duration=0\.25:offset=4\.75\[x1\]/); // 2 + 3 - 0.25
  assert.match(g2, /xfade=transition=fade:duration=0\.4:offset=5\.85\[x2\]/); // 4.75 + 1.5 - 0.4
  assert.equal(timeline(mixed).total, 6.85);
});

const SNAPSHOT_GRAPH = [
  "[0:v]trim=start=1:end=3,setpts=PTS-STARTPTS,fps=24/1,scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,settb=AVTB[v0];",
  "[1:v]trim=start=0:end=3,setpts=PTS-STARTPTS,fps=24/1,scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,fade=t=out:st=2.75:d=0.25,settb=AVTB[v1];",
  "[2:v]trim=start=0:end=1.5,setpts=PTS-STARTPTS,fps=24/1,scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,fade=t=in:st=0:d=0.25,settb=AVTB[v2];",
  "[v1][v2]concat=n=2:v=1:a=0[r1];",
  "[v0][r1]xfade=transition=fade:duration=0.5:offset=1.5[x1];",
  "[x1][3:v]overlay=x=(main_w-overlay_w)/2:y=main_h*0.7:enable='gte(t,0.25)*lt(t,1.75)'[t0];",
  "[t0]format=yuv420p[vout];",
  "anullsrc=r=48000:cl=stereo,atrim=end=6,aformat=sample_fmts=fltp:channel_layouts=stereo[abed];",
  "[4:a]atrim=start=0,asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=delays=0S:all=1,volume=-6dB[a0];",
  "[abed][a0]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]",
].join("\n");
const SNAPSHOT_ARGS = [
  "-hide_banner",
  "-nostdin",
  "-y",
  "-v",
  "error",
  "-filter_complex_threads",
  "1",
  "-i",
  "shots/launch-film__s010/preview.mp4",
  "-loop",
  "1",
  "-framerate",
  "24/1",
  "-t",
  "3",
  "-i",
  "shots/launch-film__s020/preview.png",
  "-loop",
  "1",
  "-framerate",
  "24/1",
  "-t",
  "1.5",
  "-i",
  "runs/video/launch-film/cards/s030.png",
  "-loop",
  "1",
  "-framerate",
  "24/1",
  "-t",
  "6",
  "-i",
  "runs/video/launch-film/titles/t1.png",
  "-i",
  "media/bed.wav",
  "-filter_complex",
  SNAPSHOT_GRAPH,
  "-map",
  "[vout]",
  "-map",
  "[aout]",
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-crf",
  "23",
  "-pix_fmt",
  "yuv420p",
  "-threads",
  "1",
  "-c:a",
  "aac",
  "-b:a",
  "192k",
  "-ar",
  "48000",
  "-ac",
  "2",
  "-fflags",
  "+bitexact",
  "-flags:v",
  "+bitexact",
  "-flags:a",
  "+bitexact",
  "-map_metadata",
  "-1",
  "-map_chapters",
  "-1",
  "-t",
  "6",
  "runs/video/launch-film/launch-film.animatic.mp4",
];

test("the argument list and filter graph for three clips, one dissolve, one title and one sound, exactly", () => {
  const cut = makeCut((c) => { c.clips[2].transition = { type: "fade", duration: 0.5 }; });
  const built = buildAssembly(cut, makeResolved(), { out: "runs/video/launch-film/launch-film.animatic.mp4", quality: "animatic", codec: "h264" });
  assert.deepEqual(built.args, SNAPSHOT_ARGS);
  assert.equal(built.graph, SNAPSHOT_GRAPH);
});

test("a title is on for its `for` and not a frame longer: its last instant is exclusive", () => {
  const { graph } = buildAssembly(makeCut(), makeResolved(), { out: "f.mp4" });
  assert.match(graph, /enable='gte\(t,0\.25\)\*lt\(t,1\.75\)'/);
  assert.doesNotMatch(graph, /between\(/, "between() holds both ends, which shows the title on the frame at its end too");
  // at 24 fps a title from 0.25 s for 1.5 s is frames 6 to 41: 36 frames, where both ends held would be 37
  const on = Array.from({ length: 138 }, (_, n) => n / 24).filter((time) => time >= 0.25 && time < 1.75).length;
  assert.equal(on, 36);
});

test("frames are read at the rate they were rendered at, and a cut at another rate says they are converted", () => {
  const cut = makeCut((c) => { c.format.fps = [30, 1]; });
  const resolved = makeResolved();
  // 96 frames rendered at the shots file's 24 fps are 4 s of footage, whatever rate the cut plays at
  resolved.clips.c1 = { kind: "frames", file: "shots/launch-film__s010/frames/preview", pattern: "shots/launch-film__s010/frames/preview/%06d.png", start: 0, rate: "24/1", duration: 4, audio: null };
  const { args, graph } = buildAssembly(cut, resolved, { out: "f.mp4" });
  const at = args.indexOf("shots/launch-film__s010/frames/preview/%06d.png");
  assert.deepEqual(args.slice(at - 5, at), ["-framerate", "24/1", "-start_number", "0", "-i"], "read at 24, so 96 frames last 4 s and not 3.2");
  assert.match(graph.split("\n")[0], /^\[0:v\]trim=start=1:end=3,setpts=PTS-STARTPTS,fps=30\/1,/, "and the fps filter brings them to the cut's rate");
  const before = (file) => args.slice(args.indexOf(file) - 7, args.indexOf(file));
  assert.deepEqual(before("shots/launch-film__s020/preview.png").slice(2, 4), ["-framerate", "30/1"], "a held still has no rate of its own");
  const checked = checkEdit({ plan: makePlan(), shots: makeShots(), cut, resolved });
  assert.ok(checked.notes.some((n) => /^\[rate-converted\] the cut plays at 30 fps and shots\.json says its shots were made at 24 fps: frames are read at 24 fps and converted, so a clip keeps its length and frames are repeated or dropped/.test(n)), checked.notes.join("\n"));
  assert.equal(checked.ok, true, "a note, not a finding");
  assert.equal(run().notes.some((n) => n.startsWith("[rate-converted]")), false, "the same rate needs no note");
  // a frames clip with no rate of its own (an older caller) is read at the cut's
  delete resolved.clips.c1.rate;
  const plain = buildAssembly(cut, resolved, { out: "f.mp4" }).args;
  assert.equal(plain[plain.indexOf("shots/launch-film__s010/frames/preview/%06d.png") - 4], "30/1");
});

test("a title's image outside the repository is named in the error, not the picture drawn in its place", () => {
  const cut = makeCut((c) => { c.titles[0].image = "../brand/title.png"; });
  const resolved = makeResolved();
  resolved.titles.t1 = { file: "runs/video/launch-film/titles/t1.png", image: "/elsewhere/brand/title.png", drawn: true, exists: true, outside: true };
  const found = checkEdit({ plan: makePlan(), shots: makeShots(), cut, resolved }).errors.find((f) => f.name === "outside-repo");
  assert.equal(found.id, "t1");
  assert.match(found.message, /title 't1': its image \/elsewhere\/brand\/title\.png is outside the repository/);
  assert.doesNotMatch(found.message, /titles\/t1\.png/);
});

test("a supplied video's own sound is not used, and the check says so and how to add it", () => {
  const shots = makeShots((s) => { s.shots[0].source = { type: "supplied", file: "media/interview.mp4" }; });
  const resolved = makeResolved();
  resolved.clips.c1 = { kind: "video", file: "media/interview.mp4", duration: 10, audio: null, ownSound: true };
  const checked = checkEdit({ plan: makePlan(), shots, cut: makeCut(), resolved });
  const note = checked.notes.find((n) => n.startsWith("[supplied-sound]"));
  assert.match(note, /^\[supplied-sound\] clip 'c1': the supplied file media\/interview\.mp4 carries sound, and a clip plays only its picture, so that sound is not in the film\. To use it, write it out as a WAV \(ffmpeg -i media\/interview\.mp4 -vn interview\.wav\) and add that file to cut\.json's audio as a track whose `at` is 0 and whose `in` is 1/);
  assert.equal(run().notes.some((n) => n.startsWith("[supplied-sound]")), false);
  // a silent film that carries the unused sound of a supplied clip is still silent
  const long = makeCut((c) => { c.audio = []; c.clips[0].out = 9; c.clips[1].out = 9; });
  has(checkEdit({ plan: makePlan(), shots, cut: long, resolved }).warnings, "silent-film", "film");
});

test("the cut sheet's tiles either side of a join: a fade is shown before it begins, not at its black middle", () => {
  const fade = { type: "fade", duration: 1, at: 4 }; // the clip before fades out from 3.5 s to 4 s, the next fades in until 4.5 s
  assert.deepEqual(joinTiles(fade, 24), { before: 83, after: 108 }, "the last frame before the fade-out starts, and the first after the fade-in ends");
  assert.deepEqual(joinTiles({ type: "cut", duration: 0, at: 4 }, 24), { before: 95, after: 96 });
  assert.deepEqual(joinTiles({ type: "dissolve", duration: 0.5, at: 1.5 }, 24), { before: 35, after: 48 }, "a dissolve starts at its join and ends its length later");
  const line = timeline(makeCut((c) => { c.clips[2].transition = { type: "fade", duration: 0.5 }; }));
  const j = line.joins[1];
  assert.deepEqual([j.type, j.at, joinTiles(j, 24)], ["fade", 4.5, { before: 101, after: 114 }]);
});

test("no shell: the builder returns an array of words, the graph is one word, and the command never asks for a shell", () => {
  const { args, graph } = buildAssembly(makeCut(), makeResolved(), { out: "a b; rm -rf x.mp4" });
  assert.ok(Array.isArray(args) && args.every((w) => typeof w === "string"));
  assert.equal(args.filter((w) => w === graph).length, 1, "the whole graph is one argument");
  assert.equal(args.at(-1), "a b; rm -rf x.mp4", "a hostile name stays one word");
  assert.doesNotMatch(fs.readFileSync(path.join(SCRIPTS, "lib/cut.mjs"), "utf8"), /child_process/, "the builder starts nothing");
  const cmd = fs.readFileSync(path.join(SCRIPTS, "commands/cut.mjs"), "utf8");
  assert.match(cmd, /^import \{ spawnSync \} from "node:child_process";$/m, "spawnSync alone, never exec");
  assert.doesNotMatch(cmd, /shell\s*:/);
  assert.match(cmd, /spawnSync\(exe, built\.args, \{ cwd: edit\.root/);
});

test("a still is held and a card is a picture held for the clip's length; the card carries the shot id and its words", () => {
  const { args } = buildAssembly(makeCut(), makeResolved(), { out: "f.mp4" });
  const before = (file) => args.slice(args.indexOf(file) - 7, args.indexOf(file));
  assert.deepEqual(before("shots/launch-film__s020/preview.png"), ["-loop", "1", "-framerate", "24/1", "-t", "3", "-i"]);
  assert.deepEqual(before("runs/video/launch-film/cards/s030.png"), ["-loop", "1", "-framerate", "24/1", "-t", "1.5", "-i"]);
  const card = drawCard([320, 180], { shot: "s030", says: "A hand turns the dial", note: "no render yet" });
  assert.deepEqual([card.width, card.height], [320, 180]);
  const ink = card.data.filter((v, i) => i % 3 === 0 && v > 200).length;
  assert.ok(ink > 200, `the card has text on it (${ink} lit pixels)`);
  const title = drawTitle("Launch day", [320, 180]);
  assert.equal(title.channels, 4);
  assert.ok(title.width <= 320 && title.width > 100);
  assert.ok(encodePng(title).length > 100, "a title encodes as an RGBA PNG");
});

test("the hand-off: its heading sentence, one marker per beat named by its id, each operation labelled with its concept", () => {
  const cut = makeCut();
  const doc = handoff({ cut, plan: makePlan(), resolved: makeResolved() });
  assert.equal(doc.text.split("\n")[0], HANDOFF_HEADING);
  assert.match(HANDOFF_HEADING, /connected Resolve MCP server's own tools and skills at run time/);
  const markers = doc.operations.filter((o) => o.concept === "add marker");
  assert.deepEqual(markers.map((m) => [m.name, m.frame]), [["answer", 0], ["support", 36]]);
  assert.deepEqual([...new Set(doc.operations.map((o) => o.concept))].sort(), ["add marker", "add render job", "append clips", "create timeline", "import media"]);
  const c2 = doc.operations.find((o) => o.what.startsWith("clip c2"));
  assert.deepEqual([c2.sourceIn, c2.sourceOut, c2.recordIn, c2.recordOut], [0, 72, 36, 108]);
  for (const line of doc.text.split("\n").filter((l) => l.startsWith("- "))) assert.match(line, /^- \[(create timeline|import media|append clips|add marker|add render job)\] /);
  assert.doesNotMatch(doc.text, /\u2014/);
});

// ---- the command on a repo made in the test --------------------------------------------------------

/** A repo with the plan, shots and cut, and frames folders for the shots named in `rendered`. */
function makeRepo({ rendered = ["s010", "s020"], cut = makeCut(), shots = makeShots(), frames = 72 } = {}) {
  const root = tempDir("pl-cut-");
  fs.mkdirSync(path.join(root, ".git"));
  write(root, "media/bed.wav", silentWav(1));
  const dir = path.join(root, ".agents", "narrative", "launch-film");
  write(dir, "plan.json", JSON.stringify(makePlan(), null, 2));
  write(dir, "shots.json", JSON.stringify(shots, null, 2));
  write(dir, "cut.json", JSON.stringify(cut, null, 2));
  for (const [k, id] of rendered.entries()) {
    for (let i = 0; i < frames; i++) write(root, `.agents/perceptual/shots/launch-film__${id}/frames/preview/${String(i).padStart(6, "0")}.png`, encodePng(squareFrame(i + k * 7)));
  }
  return { root, cutFile: path.join(dir, "cut.json") };
}

/** A mono 16-bit WAV of silence. */
function silentWav(seconds, rate = 48000) {
  const n = Math.round(seconds * rate), buf = Buffer.alloc(44 + 2 * n);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + 2 * n, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(2 * rate, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(2 * n, 40);
  return buf;
}

let wrapper = null;
/** Run the command module as pl.mjs would: its exit code, and a PlError's message on stderr. */
function cut(args, cwd) {
  if (!wrapper) {
    wrapper = path.join(tempDir("pl-cut-run-"), "run-cut.mjs");
    fs.writeFileSync(wrapper, [
      `import { run } from ${JSON.stringify(pathToFileURL(path.join(SCRIPTS, "commands", "cut.mjs")).href)};`,
      `import { PlError } from ${JSON.stringify(pathToFileURL(path.join(SCRIPTS, "lib", "args.mjs")).href)};`,
      "try { process.exitCode = await run(process.argv.slice(2)); }",
      "catch (e) { process.stderr.write((e instanceof PlError ? e.message : `internal error: ${e.stack}`) + \"\\n\"); process.exitCode = e instanceof PlError ? e.code : 2; }",
    ].join("\n"));
  }
  return runNode(wrapper, args, { cwd, env: ENV });
}

/** A two-clip cut over the two rendered shots: 2 s each at 12 fps with a half-second dissolve, no titles or sound. */
function twoClips() {
  const shots = makeShots((s) => { s.shots = s.shots.slice(0, 2); s.format = { fps: [12, 1], size: [160, 120], target: 3.5 }; });
  const cutDoc = makeCut((c) => {
    c.format = { fps: [12, 1], size: [160, 120], audioRate: 48000 };
    c.clips = [{ id: "c1", shot: "s010", beats: ["answer"], in: 0, out: 2 }, { id: "c2", shot: "s020", beats: ["support"], in: 0, out: 2, transition: { type: "dissolve", duration: 0.5 } }];
    c.titles = []; c.audio = [];
  });
  return { shots, cut: cutDoc };
}

test("check and handoff through the command; the help names every subcommand", () => {
  const { root, cutFile } = makeRepo({ ...twoClips() });
  const ok = cut(["check", cutFile, "--json"], root);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(JSON.parse(ok.stdout).runtime, 3.5);
  const h = cut(["handoff", cutFile, "--for", "resolve"], root);
  assert.equal(h.status, 0, h.stderr);
  assert.equal(h.stdout.split("\n")[0], HANDOFF_HEADING);
  assert.match(h.stdout, /\[import media\] \.agents\/perceptual\/shots\/launch-film__s010\/frames\/preview/);
  assert.equal(cut(["handoff", cutFile, "--for", "premiere"], root).status, 2);
  const help = cut(["--help"], root);
  for (const word of ["check", "assemble", "sheet", "handoff", "--dry-run", "--allow-outside"]) assert.ok(help.stdout.includes(word), word);
  const bad = makeRepo({ cut: makeCut((c) => { c.clips[1].beats = ["nope"]; }) });
  const failed = cut(["check", bad.cutFile], bad.root);
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /error: \[beat-unknown\]/);
});

test("--dry-run prints the argv and graph and writes nothing; a missing render becomes a card in an animatic, an error in a final", () => {
  const { root, cutFile } = makeRepo({ rendered: ["s010"] });
  const before = fs.readdirSync(path.join(root, ".agents", "perceptual")).sort();
  const dry = cut(["assemble", cutFile, "--dry-run"], root);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /argv \(run from the repository's root, no shell\):/);
  assert.match(dry.stdout, /cards\/s020\.png/);
  assert.match(dry.stdout, /filter graph:/);
  assert.deepEqual(fs.readdirSync(path.join(root, ".agents", "perceptual")).sort(), before, "no runs folder, no card, no title");
  const final = cut(["assemble", cutFile, "--dry-run", "--quality", "final", "--json"], root);
  assert.equal(final.status, 1);
  assert.ok(JSON.parse(final.stdout).errors.some((f) => f.name === "input-missing" && f.id === "c2"));
});

test("a supplied file outside the repository is refused without --allow-outside", () => {
  const away = tempDir("pl-cut-away-");
  const outsideFile = write(away, "clip.png", encodePng(squareFrame(1)));
  const shots = makeShots((s) => { s.shots[2].source = { type: "supplied", file: outsideFile }; });
  const { root, cutFile } = makeRepo({ shots });
  const r = cut(["assemble", cutFile, "--json"], root);
  assert.equal(r.status, 1);
  const doc = JSON.parse(r.stdout);
  assert.ok(doc.errors.some((f) => f.name === "outside-repo" && f.id === "c3"), r.stdout);
  assert.equal(doc.written, null);
  assert.equal(fs.existsSync(path.join(root, ".agents", "perceptual", "runs")), false);
  const allowed = cut(["assemble", cutFile, "--allow-outside", "--dry-run", "--json"], root);
  assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);
});

test("one real encode: two tiny clips with a dissolve, the film's length, cut.plan.json, and the sheet", { skip: !hasFfmpeg }, () => {
  const { root, cutFile } = makeRepo({ ...twoClips(), frames: 24 });
  const r = cut(["assemble", cutFile, "--json"], root);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const doc = JSON.parse(r.stdout);
  const film = path.join(root, ".agents", "perceptual", "runs", "video", "launch-film", "launch-film.animatic.mp4");
  assert.equal(doc.written, film);
  const info = probe(film);
  assert.ok(Math.abs(info.duration - 3.5) < 0.1, `${info.duration} s`);
  assert.equal(info.frames, 42);
  const record = JSON.parse(fs.readFileSync(path.join(path.dirname(film), "cut.plan.json"), "utf8"));
  assert.equal(record.argv[0], "ffmpeg");
  assert.match(record.ffmpeg, /^ffmpeg version /);
  assert.equal(record.output.sha256.length, 64);
  assert.equal(record.inputs.length, 2);
  assert.match(record.determinism, /same ffmpeg build/);
  const sheet = cut(["sheet", cutFile, "--json"], root);
  assert.equal(sheet.status, 0, sheet.stderr);
  assert.deepEqual([JSON.parse(sheet.stdout).clips, JSON.parse(sheet.stdout).cuts], [2, 1]);
  assert.ok(fs.existsSync(JSON.parse(sheet.stdout).sheet));
});

test("a real encode of a cut then a dissolve, over a card, a title and a sound: concat feeds xfade, and the card is drawn", { skip: !hasFfmpeg }, () => {
  // the factory cut at 12 fps: c1 cuts to c2 (concat), which dissolves into c3 (a card: s030 has no render)
  const shots = makeShots((s) => { s.format = { fps: [12, 1], size: [160, 120], target: 6.25 }; });
  const cutDoc = makeCut((c) => { c.format = { fps: [12, 1], size: [160, 120], audioRate: 48000 }; c.clips[1].transition = { type: "cut" }; });
  const { root, cutFile } = makeRepo({ shots, cut: cutDoc, frames: 48 });
  const r = cut(["assemble", cutFile, "--json"], root);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.ok(Math.abs(probe(doc.written).duration - 6.25) < 0.1, `${probe(doc.written).duration} s`); // 2 + 3 + 1.5 - 0.25
  const runDir = path.dirname(doc.written);
  assert.ok(fs.existsSync(path.join(runDir, "cards", "s030.png")) && fs.existsSync(path.join(runDir, "titles", "t1.png")));
});

test("a real encode at another rate than the shots were made at: each clip keeps its length, and the check names the conversion", { skip: !hasFfmpeg }, () => {
  // 24 frames a shot, made at 12 fps: 2 s each. The cut plays at 24 fps.
  const { shots, cut: cutDoc } = twoClips();
  cutDoc.format.fps = [24, 1];
  const { root, cutFile } = makeRepo({ shots, cut: cutDoc, frames: 24 });
  const checked = cut(["check", cutFile], root);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.match(checked.stdout, /note: \[rate-converted\] the cut plays at 24 fps and shots\.json says its shots were made at 12 fps/);
  assert.doesNotMatch(checked.stdout, /clip-out-of-range/, "read at 12 fps, 24 frames are the 2 s the clip asks for");
  const r = cut(["assemble", cutFile, "--json"], root);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const info = probe(JSON.parse(r.stdout).written);
  assert.ok(Math.abs(info.duration - 3.5) < 0.1, `${info.duration} s`);
  assert.equal(info.frames, 84, "3.5 s at the cut's 24 fps");
});

test("a supplied video with a sound stream: the check says its sound is not used", { skip: !hasFfmpeg }, () => {
  const shots = makeShots((s) => { s.shots = s.shots.slice(0, 2); s.shots[0].source = { type: "supplied", file: "media/talk.mp4" }; s.format = { fps: [12, 1], size: [160, 120], target: 3.5 }; });
  const { root, cutFile } = makeRepo({ shots, cut: twoClips().cut, frames: 24 });
  const made = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=12:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-shortest", "-pix_fmt", "yuv420p", path.join(root, "media", "talk.mp4")], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const checked = cut(["check", cutFile], root);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.match(checked.stdout, /note: \[supplied-sound\] clip 'c1': the supplied file media\/talk\.mp4 carries sound, and a clip plays only its picture/);
  assert.match(checked.stdout, /ffmpeg -i media\/talk\.mp4 -vn talk\.wav/);
});

test("the sources hold no process.exit", () => {
  for (const file of ["commands/cut.mjs", "lib/cut.mjs", "lib/ffmpeg.mjs"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(SCRIPTS, file), "utf8"), /process\.exit\s*\(/, file);
  }
});
