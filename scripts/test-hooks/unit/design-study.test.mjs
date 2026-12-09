// The reference study on clips whose motion is known. Every clip is made here:
// a seeded texture, sampled per frame through a known eased camera with the
// area's own bilinear sampler, so the study's answer has a true value to be
// held to. Nothing is committed as a picture, and no random number is drawn.
//
// The clip maker lives in this file because design-fixtures.mjs is shared by
// fifteen suites; it borrows that file's seeded generator and texture.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { isolatedHome, mulberry32, PLUGIN, tempDir, texture } from "./design-fixtures.mjs";

import { bezierY, EASINGS, project, resolveRecipe, validateRecipe } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/camera.mjs";
import { bilinear } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/flow.mjs";
import { decodePng, encodePng } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/png.mjs";
import { coarseShift, cutCandidates, fitCurve, fitEasing, fitSimilarity, memorySource, studyClip } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/study.mjs";

const LIB = path.join(PLUGIN, "scripts", "lib", "study.mjs");
const COMMAND = path.join(PLUGIN, "scripts", "commands", "study.mjs");
const W = 160, H = 120, FPS = 24;

// ---- clips of known motion -------------------------------------------------------------------

const easeAt = (name, u) => (name === "linear" ? u : bezierY(u, ...EASINGS[name]));

/** Seeded shake: three sines a little apart, each with its own phase and gain, in pixels a frame. */
function shakeOffsets(n, amp, seed) {
  const rand = mulberry32(seed), parts = [3.1, 5.3, 7.7].map((hz) => ({ hz, px: rand() * 6.28, py: rand() * 6.28, g: 0.5 + rand() }));
  return Array.from({ length: n }, (_, k) => {
    let x = 0, y = 0;
    for (const p of parts) { x += p.g * Math.sin((6.2832 * p.hz * k) / FPS + p.px); y += p.g * Math.sin((6.2832 * p.hz * k) / FPS + p.py); }
    return [amp * x, amp * y];
  });
}

/**
 * A clip of a textured plane seen by a camera whose view centre travels `pan` and `tilt` frame-widths (right
 * and up), turns `roll` degrees (the picture clockwise) and grows by `zoom`, all on one easing. Frame pixel p
 * shows the plane at centre + R(-roll)(p - c) / zoom. `near` adds a second plane over the lower part of the
 * frame that travels and grows `rate` times as fast, as a nearer layer does; `patch` a textured rectangle
 * crossing the screen on its own; `shake` a seeded wobble of the view centre; `flat` a grey card.
 * Returns { frames: [{ index, luma, img }], width, height, fps, truth, offsets }.
 */
function synthClip({ frames = 24, seed = 1, cell = 6, lo = 40, hi = 200, pan = 0, tilt = 0, roll = 0, zoom = 1, ease = "linear", shake = null, near = null, patch = null, flat = false, first = 0 } = {}) {
  const PW = W * 3, PH = H * 3;
  const plane = (s, o = {}) => Float32Array.from(texture(PW, PH, { cell, lo, hi, seed: s, ...o }));
  const far = flat ? null : plane(seed), nearTex = near ? plane(seed + 101, { lo: 20, hi: 255 }) : null;
  const patchTex = patch ? Float32Array.from(texture(patch.size[0], patch.size[1], { cell: 5, lo: 30, hi: 250, seed: seed + 202 })) : null;
  const offsets = shake ? shakeOffsets(frames, shake.amp, shake.seed ?? 9) : null;
  const cx = (W - 1) / 2, cy = (H - 1) / 2, truth = [], out = [];
  for (let k = 0; k < frames; k++) {
    const e = easeAt(ease, frames > 1 ? k / (frames - 1) : 0);
    const m = { x: pan * W * e + (offsets ? offsets[k][0] : 0), y: -tilt * W * e + (offsets ? offsets[k][1] : 0), roll: roll * e, zoom: 1 + (zoom - 1) * e };
    truth.push(m);
    const c = Math.cos((-m.roll * Math.PI) / 180), s = Math.sin((-m.roll * Math.PI) / 180), zn = near ? m.zoom ** near.rate : 1;
    const luma = new Float32Array(W * H), data = new Uint8Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const X = x - cx, Y = y - cy, rx = c * X - s * Y, ry = s * X + c * Y;
      let v = 90;
      if (!flat) {
        v = bilinear(far, PW, PH, PW / 2 + m.x + rx / m.zoom, PH / 2 + m.y + ry / m.zoom);
        if (near) {
          const qx = near.rate * m.x + rx / zn, qy = near.rate * m.y + ry / zn;
          if (qy > (near.from - 0.5) * H) v = bilinear(nearTex, PW, PH, PW / 2 + qx, PH / 2 + qy);
        }
        if (patch) {
          const px = x - (patch.start[0] + patch.velocity[0] * k), py = y - (patch.start[1] + patch.velocity[1] * k);
          if (px >= 0 && py >= 0 && px < patch.size[0] - 1 && py < patch.size[1] - 1) v = bilinear(patchTex, patch.size[0], patch.size[1], px, py);
        }
      }
      const q = Math.round(v), i = y * W + x;
      luma[i] = q / 255; data[i * 3] = data[i * 3 + 1] = data[i * 3 + 2] = q;
    }
    out.push({ index: first + k, luma, img: { width: W, height: H, channels: 3, data } });
  }
  return { frames: out, width: W, height: H, fps: FPS, truth, offsets };
}

// one study per clip, however many tests read it: the flow is the slow part
const done = new Map();
function studied(key, spec, opts = {}) {
  if (!done.has(key)) {
    const clip = synthClip(spec);
    done.set(key, studyClip(memorySource(clip.frames, clip), { every: 1, name: key, from: { file: `/somewhere/private/${key}.mp4`, sha256: "0".repeat(64) }, ...opts })
      .then((result) => ({ clip, result, seg: result.segments[0] })));
  }
  return done.get(key);
}

const within = (got, want, share) => Math.abs(got - want) <= Math.abs(want) * share;
const bare = ({ learned, ...recipe }) => recipe;

/** The largest gap between a fitted curve and the true easing, as a share of the move. */
function easingGap(fit, times, ease) {
  const v0 = fit.fitted[0], d = fit.fitted.at(-1) - v0, T = times.at(-1);
  return Math.max(...fit.fitted.map((v, i) => Math.abs((v - v0) / d - easeAt(ease, times[i] / T))));
}

// ---- the fits, on numbers alone --------------------------------------------------------------

test("a similarity is fitted to a flow field exactly, and a quarter of the frame moving its own way does not pull it", () => {
  const w = 120, h = 90, cx = (w - 1) / 2, cy = (h - 1) / 2, a = 0.02, b = 0.01, tx = 1.5, ty = -0.75;
  const u = new Float32Array(w * h), v = new Float32Array(w * h), confidence = new Float32Array(w * h).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x - cx, Y = y - cy, own = x < 60 && y < 45;
    u[y * w + x] = own ? 4 : a * X - b * Y + tx;
    v[y * w + x] = own ? 3 : b * X + a * Y + ty;
  }
  const fit = fitSimilarity({ u, v, confidence, width: w, height: h });
  assert.ok(Math.abs(fit.tx - tx) < 1e-3 && Math.abs(fit.ty - ty) < 1e-3, `shift (${fit.tx}, ${fit.ty})`);
  assert.ok(Math.abs(fit.rot - (Math.atan2(b, 1 + a) * 180) / Math.PI) < 1e-3, `rotation ${fit.rot}`);
  assert.ok(Math.abs(fit.logScale - Math.log(Math.hypot(1 + a, b))) < 1e-5, `log scale ${fit.logScale}`);
  assert.ok(fit.inliers > 0.7 && fit.inliers < 0.8, `the quarter that moved alone is outside: inlier share ${fit.inliers}`);
});

test("a flow field with no confidence anywhere is not fitted at all", () => {
  const n = 120 * 90;
  assert.equal(fitSimilarity({ u: new Float32Array(n), v: new Float32Array(n), confidence: new Float32Array(n), width: 120, height: 90 }), null);
});

test("an easing is recovered from its samples: straight snaps to linear, a named curve to its name, another keeps its points", () => {
  const us = Array.from({ length: 25 }, (_, i) => i / 24);
  assert.equal(fitEasing(us, us).ease, "linear");
  for (const name of ["ease-in", "ease-out", "ease-in-out", "expo-out", "s-curve"]) {
    const f = fitEasing(us, us.map((u) => easeAt(name, u)));
    assert.equal(f.ease, name);
    assert.ok(f.max < 1e-9, `${name}: ${f.max}`);
  }
  const odd = [0.2, 0.6, 0.5, 0.1], f = fitEasing(us, us.map((u) => bezierY(u, ...odd)));
  assert.equal(typeof f.ease, "object");
  assert.ok(f.bezier[0] >= 0 && f.bezier[0] <= 1 && f.bezier[2] >= 0 && f.bezier[2] <= 1, "x1 and x2 stay within 0..1");
  assert.ok(f.max < 0.01, `an unnamed curve is followed within 1 %: ${f.max}`);
});

test("a curve that moves, holds, and moves again is split where one bezier leaves it, into at most four pieces", () => {
  const ts = Array.from({ length: 49 }, (_, i) => i / 24);
  const vs = ts.map((t) => (t < 0.6 ? 5 * easeAt("ease-in-out", t / 0.6) : t > 1.4 ? 5 + 5 * easeAt("ease-in-out", (t - 1.4) / 0.6) : 5));
  assert.ok(fitCurve(ts, vs, { maxPieces: 1 }).maxError > 0.04, "one bezier cannot hold a stair");
  const f = fitCurve(ts, vs);
  assert.ok(f.segments > 1 && f.segments <= 4, `pieces ${f.segments}`);
  assert.ok(f.maxError < 0.04, `max error ${f.maxError}`);
  assert.ok(Math.max(...f.fitted.map((v, i) => Math.abs(v - vs[i]))) < 0.4, "the pieces together stay within 4 % of the range, 10");
  assert.deepEqual([f.pieces[0].i0, f.pieces.at(-1).i1], [0, 48]);
  for (let i = 1; i < f.pieces.length; i++) assert.equal(f.pieces[i].i0, f.pieces[i - 1].i1, "pieces run end to end");
  assert.equal(fitCurve(ts, ts.map(() => 3)), null, "a curve with no range has no fit");
});

test("cut candidates: one spike alone is a cut to confirm, spikes side by side are a stretch too fast to follow", () => {
  const d = Array.from({ length: 30 }, () => 0.002);
  d[10] = 0.05; d[20] = 0.05; d[21] = 0.06; d[22] = 0.05;
  const c = cutCandidates({ d });
  assert.deepEqual(c.hard, [10]);
  assert.deepEqual(c.fast, [[20, 22]]);
  assert.deepEqual(cutCandidates({ d: d.map(() => 0.002) }).hard, []);
});

// ---- cuts ------------------------------------------------------------------------------------

function twoShots() {
  const a = synthClip({ frames: 14, pan: 0.2, seed: 1 }), b = synthClip({ frames: 12, pan: -0.15, seed: 50, first: 14 });
  return { frames: [...a.frames, ...b.frames], width: W, height: H, fps: FPS };
}

test("a cut between two textures is found at its frame, each side is studied alone, and a smooth pan has none", async () => {
  const clip = twoShots();
  const r = await studyClip(memorySource(clip.frames, clip), { every: 1, name: "two" });
  assert.equal(r.cuts.length, 1);
  assert.equal(r.cuts[0].frame, 14);
  assert.equal(r.cuts[0].kind, "hard");
  assert.ok(r.cuts[0].match < 0.5, `no motion explains the new frame: match ${r.cuts[0].match}`);
  assert.deepEqual(r.segments.map((s) => s.frames), [[0, 13], [14, 25]]);
  assert.ok(within(r.segments[0].recovered.pan.frameWidths, 0.2, 0.03) && within(r.segments[1].recovered.pan.frameWidths, -0.15, 0.03));
  assert.deepEqual(r.segments.map((s) => s.recipe.id), ["two-1", "two-2"]);
  assert.deepEqual(r.rhythm, { cuts: 1, shots: 2, unit: "seconds", meanShot: 0.5417, medianShot: 0.5417, cutsPerMinute: 55.385 });
  const { result } = await studied("pan-ease-in-out", { pan: 0.4, ease: "ease-in-out" });
  assert.deepEqual(result.cuts, []);
  assert.equal(result.segments.length, 1);
});

test("a dissolve is a soft cut with the frames it runs between, and the blended frames belong to neither shot", async () => {
  const a = synthClip({ frames: 10, pan: 0.1, seed: 1 }), b = synthClip({ frames: 10, seed: 50, lo: 60, hi: 250 });
  const blend = Array.from({ length: 6 }, (_, k) => ({ luma: a.frames[9].luma.map((v, i) => Math.round(255 * (v + ((k + 1) / 7) * (b.frames[0].luma[i] - v))) / 255) }));
  const frames = [...a.frames, ...blend, ...b.frames].map((f, i) => ({ index: i, luma: f.luma }));
  const r = await studyClip(memorySource(frames, a), { every: 1 });
  assert.equal(r.cuts.length, 1);
  assert.equal(r.cuts[0].kind, "soft");
  assert.deepEqual([r.cuts[0].from, r.cuts[0].to], [9, 16]);
  assert.deepEqual(r.segments.map((s) => s.frames), [[0, 9], [16, 25]]);
});

test("a brightness ramp on a still shot is no cut: the picture's structure never changed, only how bright it is", async () => {
  const base = synthClip({ frames: 30, seed: 4 });
  const lit = (gain, lift) => (f, i) => ({ index: i, luma: f.luma.map((v) => Math.min(1, Math.round(255 * (v * gain(i) + lift(i))) / 255)) });
  const ramp = (i) => Math.min(1, Math.max(0, (i - 8) / 10)); // frames 8 to 18
  // an exposure ramp (the whole picture scaled), a lift (the whole picture offset), and a one-frame exposure step
  for (const [what, frames] of [
    ["an exposure ramp", base.frames.map(lit((i) => 1 + 0.6 * ramp(i), () => 0))],
    ["a lift", base.frames.map(lit(() => 0.7, (i) => 0.25 * ramp(i)))],
    ["a dimming ramp", base.frames.map(lit((i) => 1 - 0.5 * ramp(i), () => 0))],
    ["an exposure step", base.frames.map(lit((i) => (i < 15 ? 0.7 : 1.1), () => 0))],
  ]) {
    const r = await studyClip(memorySource(frames, base), { every: 1, name: "ramp" });
    assert.deepEqual(r.cuts, [], `${what} was read as a cut: ${JSON.stringify(r.cuts)}`);
    assert.equal(r.segments.length, 1, `${what}: one shot`);
    // the cut is what this pins. The motion fit assumes constant brightness, so a strong change can still colour it
    // (the dimming ramp reads as a third of a degree of roll); nothing here may read as travel or a zoom
    const seen = r.segments[0].recovered;
    assert.deepEqual([seen.pan.moved, seen.tilt.moved, seen.zoom.moved], [false, false, false], `${what}: the camera did not travel or zoom`);
    if (what === "an exposure ramp" || what === "a lift") assert.equal(r.segments[0].kind, "lock-off", what);
  }
  // a fade to black still ends the shot: at black there is no structure left to compare
  const other = synthClip({ frames: 10, seed: 50, lo: 60, hi: 250 });
  const faded = [...base.frames.slice(0, 10), ...Array.from({ length: 6 }, (_, k) => ({ luma: base.frames[9].luma.map((v) => Math.round(255 * v * (1 - (k + 1) / 6)) / 255) })), ...other.frames].map((f, i) => ({ index: i, luma: f.luma }));
  const fade = await studyClip(memorySource(faded, base), { every: 1, name: "fade" });
  assert.ok(fade.cuts.length >= 1, "a fade out to black, then another shot, is a cut");
});

test("a subject that fills most of the frame reads as camera motion, and every result says that it would", async () => {
  // a textured card over 80 % of the frame slides right across a still background: the camera never moved
  const { seg } = await studied("big-subject", { frames: 20, patch: { size: [150, 100], start: [0, 10], velocity: [1.2, 0] } });
  assert.notEqual(seg.kind, "lock-off", "the card's own slide is taken for the camera's: the limit this test pins");
  assert.ok(seg.recovered.pan.moved && seg.recovered.pan.frameWidths < 0, `read as a pan to the left: ${seg.recovered.pan.frameWidths} frame-widths`);
  const STANDING = /^whether the camera or the subject moved, when the subject fills most of the frame: the largest region that moves as one is taken as the background, so a subject that large reads as camera motion/;
  assert.ok(seg.cannot.some((c) => STANDING.test(c)), seg.cannot.join("\n"));
  assert.ok(seg.recipe.learned.cannot.some((c) => STANDING.test(c)), "and the recipe carries it");
  // standing: a clip with nothing of the kind in it says it too
  for (const key of ["lock-off", "pan-ease-in-out"]) {
    const other = (await studied(key, key === "lock-off" ? {} : { pan: 0.4, ease: "ease-in-out" })).seg;
    assert.equal(other.cannot.filter((c) => STANDING.test(c)).length, 1, key);
  }
});

test("a whip is not a cut: the frame that jumped is found a long way along, and the extent is flagged as an underestimate", async () => {
  const clip = synthClip({ frames: 20, pan: 0.9, ease: "whip" });
  const jump = coarseShift(clip.frames[9].luma, clip.frames[10].luma, W, H);
  assert.ok(jump.match > 0.5 && jump.dx < -30, `the lost frame is the old one shifted: ${JSON.stringify(jump)}`);
  const { result, seg } = await studied("whip", { frames: 20, pan: 0.9, ease: "whip" });
  assert.deepEqual(result.cuts, []);
  assert.ok(result.fast.length >= 1);
  assert.ok(seg.kinds.includes("whip"));
  assert.ok(seg.pairs.fast >= 1);
  assert.equal(seg.recovered.pan.underestimated, true);
  assert.ok(seg.recovered.pan.frameWidths < 0.9 * 0.9, `not reported as the true extent: ${seg.recovered.pan.frameWidths}`);
  assert.ok(seg.recovered.pan.confidence < 0.6);
  assert.ok(seg.cannot.some((c) => c.includes("underestimate")));
});

// ---- one move at a time ----------------------------------------------------------------------

for (const ease of ["linear", "ease-in-out", "ease-out"]) {
  test(`a ${ease} pan: its extent within 3 %, its curve within 3 % of the true easing`, async () => {
    const { seg } = await studied(`pan-${ease}`, { pan: 0.4, ease });
    assert.equal(seg.kind, "pan");
    assert.ok(within(seg.recovered.pan.frameWidths, 0.4, 0.03), `extent ${seg.recovered.pan.frameWidths}`);
    assert.equal(seg.recovered.pan.unit, "frame-widths");
    assert.ok(easingGap(seg.fits.pan, seg.times, ease) <= 0.03, `curve gap ${easingGap(seg.fits.pan, seg.times, ease)}`);
    assert.deepEqual(seg.layers.map((l) => [l.form, l.ease]), [["rotate", ease]]);
    assert.ok(seg.fit.maxError < 0.03 && seg.fit.segments === 1);
    assert.equal(seg.recovered.tilt.moved, false);
    assert.equal(seg.recovered.shake.present, false);
  });
}

test("the default step, every second frame, recovers the same pan, and reads the shot to its last frame", async () => {
  const { seg } = await studied("pan-every-2", { pan: 0.4, ease: "ease-in-out" }, { every: 2 });
  // 24 frames: 0, 2, ... 22, and then 23 as one shorter step
  assert.equal(seg.pairs.count, 12);
  assert.ok(Math.abs(seg.times.at(-1) - 23 / FPS) < 1e-9 && Math.abs(seg.times.at(-2) - 22 / FPS) < 1e-9, `times end ${seg.times.slice(-2)}`);
  assert.ok(within(seg.recovered.pan.frameWidths, 0.4, 0.03), `extent ${seg.recovered.pan.frameWidths}`);
  assert.equal(seg.layers[0].ease, "ease-in-out");
});

test("a tilt down is a negative tilt, and a field of view turns it into degrees", async () => {
  const { seg } = await studied("tilt", { tilt: -0.25, ease: "ease-out" }, { hfov: 40 });
  assert.equal(seg.kind, "tilt");
  assert.ok(within(seg.recovered.tilt.frameWidths, -0.25, 0.03), `extent ${seg.recovered.tilt.frameWidths}`);
  assert.equal(seg.recovered.tilt.unit, "degrees");
  const degrees = (-0.25 * 2 * Math.tan((20 * Math.PI) / 180) * 180) / Math.PI;
  assert.ok(within(seg.recovered.tilt.extent, degrees, 0.03), `${seg.recovered.tilt.extent} against ${degrees}`);
  assert.deepEqual(seg.assumed, { hfov: 40, subjectDistance: null });
  assert.ok(within(seg.layers[0].pitch, degrees, 0.03));
  assert.equal(seg.cannot.some((c) => c.startsWith("pan, tilt and shake in degrees")), false);
});

test("a zoom: its ratio within 2 %", async () => {
  const { seg } = await studied("zoom", { zoom: 1.3, ease: "ease-in-out" });
  assert.ok(within(seg.recovered.zoom.ratio, 1.3, 0.02), `ratio ${seg.recovered.zoom.ratio}`);
  assert.ok(easingGap(seg.fits.zoom, seg.times, "ease-in-out") <= 0.03);
  const layer = seg.layers.find((l) => l.form === "zoom");
  assert.ok(within(layer.to / layer.from, 1.3, 0.02));
  assert.equal(seg.recovered.pan.moved || seg.recovered.tilt.moved || seg.recovered.roll.moved, false);
});

test("a roll: within 0.2 degrees", async () => {
  const { seg } = await studied("roll", { roll: 8, ease: "ease-in-out" });
  assert.equal(seg.kind, "roll");
  assert.ok(Math.abs(seg.recovered.roll.extent - 8) <= 0.2, `roll ${seg.recovered.roll.extent}`);
  assert.equal(seg.recovered.roll.unit, "degrees");
  assert.ok(Math.abs(seg.layers[0].roll - 8) <= 0.2);
});

test("a pan and a zoom together are both recovered", async () => {
  const { seg } = await studied("pan-zoom", { pan: 0.3, zoom: 1.25, ease: "ease-in-out" });
  assert.equal(seg.kind, "pan+zoom-or-dolly");
  assert.ok(within(seg.recovered.pan.frameWidths, 0.3, 0.03), `pan ${seg.recovered.pan.frameWidths}`);
  assert.ok(within(seg.recovered.zoom.ratio, 1.25, 0.02), `zoom ${seg.recovered.zoom.ratio}`);
  assert.deepEqual(seg.layers.map((l) => l.form), ["rotate", "zoom"]);
});

test("a still camera on a textured scene is a lock-off with nothing moved", async () => {
  const { seg } = await studied("lock-off", {});
  assert.equal(seg.kind, "lock-off");
  assert.deepEqual(seg.layers, [{ form: "static" }]);
  assert.equal(seg.recovered.zoom.ratio, 1);
});

// ---- what a flat scene cannot say, and what depth can ----------------------------------------

test("a planar scene: the zoom is ambiguous, zoom-or-dolly, and the recipe says so", async () => {
  const { seg } = await studied("zoom", { zoom: 1.3, ease: "ease-in-out" });
  assert.equal(seg.recovered.zoom.kind, "zoom-or-dolly");
  assert.equal(seg.recovered.zoom.ambiguous, true);
  assert.equal(seg.parallax.radial.found, false);
  assert.ok(seg.kinds.includes("zoom-or-dolly"));
  assert.ok(seg.recipe.learned.cannot.some((c) => c.startsWith("zoom versus dolly")), seg.recipe.learned.cannot.join(" | "));
  const pan = (await studied("pan-linear", { pan: 0.4, ease: "linear" })).seg;
  assert.equal(pan.recovered.pan.ambiguous, true);
  assert.ok(pan.cannot.some((c) => c.startsWith("pan versus truck")));
});

test("two layers sliding at different rates are parallax: the move is travel, a truck, not a turn", async () => {
  const { seg } = await studied("truck", { pan: 0.25, ease: "ease-in-out", near: { rate: 1.6, from: 0.68 } });
  assert.equal(seg.parallax.lateral.found, true);
  assert.ok(Math.abs(seg.parallax.lateral.amount - 0.6) < 0.1, `the near layer runs 0.6 faster: ${seg.parallax.lateral.amount}`);
  assert.equal(seg.kind, "truck");
  assert.equal(seg.recovered.pan.kind, "truck");
  assert.equal(seg.recovered.pan.ambiguous, false);
  assert.ok(within(seg.recovered.pan.frameWidths, 0.25, 0.03), `the ground's own travel: ${seg.recovered.pan.frameWidths}`);
  assert.deepEqual(seg.layers.map((l) => [l.form, l.axis, l.direction]), [["translate", "right", 1]]);
  assert.ok(seg.cannot.some((c) => c.startsWith("the travel in metres")));
});

test("two layers growing at different rates are parallax too: a dolly, written as travel toward the subject", async () => {
  const { seg } = await studied("dolly", { zoom: 1.3, ease: "linear", near: { rate: 1.6, from: 0.68 } }, { subjectDistance: 3 });
  assert.equal(seg.parallax.radial.found, true);
  assert.equal(seg.recovered.zoom.kind, "dolly");
  assert.equal(seg.recovered.zoom.ambiguous, false);
  assert.ok(seg.kinds.includes("push"));
  const layer = seg.layers.find((l) => l.form === "translate");
  assert.equal(layer.axis, "forward");
  // closing from 3 m until the picture is 1.3 times the size: 3 (1 - 1 / 1.3) m
  assert.ok(within(layer.distance, 3 * (1 - 1 / 1.3), 0.03), `travel ${layer.distance}`);
  assert.equal(seg.recipe.start.distance, 3);
});

test("a patch crossing a quarter of the frame on its own does not move the fit, and is not taken for depth", async () => {
  const { seg } = await studied("patch", { pan: 0.4, ease: "ease-in-out", patch: { size: [44, 36], start: [20, 10], velocity: [0.5, 2.5] } });
  assert.ok(within(seg.recovered.pan.frameWidths, 0.4, 0.03), `pan ${seg.recovered.pan.frameWidths}`);
  assert.equal(seg.recovered.tilt.moved, false);
  assert.equal(seg.layers[0].ease, "ease-in-out");
  assert.ok(seg.pairs.inliers < 0.9, `the patch is counted out: inlier share ${seg.pairs.inliers}`);
  assert.equal(seg.kind, "pan");
});

// ---- shake -----------------------------------------------------------------------------------

function shakeTruth(clip) {
  const rmsOf = (k) => { const m = clip.offsets.reduce((s, o) => s + o[k], 0) / clip.offsets.length; return Math.sqrt(clip.offsets.reduce((s, o) => s + (o[k] - m) ** 2, 0) / clip.offsets.length) / W; };
  return Math.hypot(rmsOf(0), rmsOf(1)) / Math.SQRT2;
}

test("seeded shake: its RMS amplitude within 20 %, alone and on top of a pan", async () => {
  const still = await studied("shake", { frames: 48, shake: { amp: 0.6 } });
  assert.equal(still.seg.kind, "handheld");
  assert.equal(still.seg.recovered.shake.present, true);
  assert.ok(within(still.seg.recovered.shake.frameWidths, shakeTruth(still.clip), 0.2), `${still.seg.recovered.shake.frameWidths} against ${shakeTruth(still.clip)}`);
  assert.ok(still.seg.recovered.shake.frequency >= 3 && still.seg.recovered.shake.frequency <= 8, `dominant frequency ${still.seg.recovered.shake.frequency}`);
  assert.deepEqual(still.seg.layers.map((l) => l.form), ["handheld"]);
  const moving = await studied("shake-pan", { frames: 48, pan: 0.4, ease: "ease-in-out", shake: { amp: 0.6 } });
  assert.equal(moving.seg.kind, "pan+handheld");
  assert.ok(within(moving.seg.recovered.shake.frameWidths, shakeTruth(moving.clip), 0.2), `${moving.seg.recovered.shake.frameWidths} against ${shakeTruth(moving.clip)}`);
  assert.ok(within(moving.seg.recovered.pan.frameWidths, 0.4, 0.03), `the pan under the shake: ${moving.seg.recovered.pan.frameWidths}`);
});

// ---- nothing to measure ----------------------------------------------------------------------

test("a textureless clip is not measured: no zeros, no recipe, and the reason", async () => {
  const { seg } = await studied("flat", { flat: true });
  assert.equal(seg.status, "not-measured");
  assert.equal(seg.recipe, null);
  assert.deepEqual(seg.recovered, { pan: null, tilt: null, roll: null, zoom: null, shake: null });
  assert.equal(seg.pairs.measured, 0);
  assert.match(seg.reason, /too little texture/);
  assert.match(seg.cannot[0], /anything about this segment/);
});

// ---- the recipes -----------------------------------------------------------------------------

test("every recipe the study wrote is sound and resolves, and names its source by base name only", async () => {
  const keys = [...done.keys()];
  assert.ok(keys.length >= 12, `studies so far: ${keys.join(", ")}`);
  let recipes = 0;
  for (const key of keys) {
    const { result } = await done.get(key);
    for (const seg of result.segments) {
      if (!seg.recipe) { assert.equal(seg.status, "not-measured", key); continue; }
      recipes++;
      assert.deepEqual(validateRecipe(bare(seg.recipe)), [], key);
      const move = resolveRecipe(bare(seg.recipe));
      assert.equal(move.kind, "move");
      const L = seg.recipe.learned;
      assert.equal(L.from.file, `${key}.mp4`);
      assert.equal(/[\\/]/.test(L.from.file), false);
      assert.deepEqual(Object.keys(L), ["from", "method", "recovered", "assumed", "cannot", "fit"]);
      assert.deepEqual(Object.keys(L.from), ["file", "sha256", "frames", "fps"]);
      assert.deepEqual(Object.keys(L.recovered), ["pan", "tilt", "roll", "zoom", "shake"]);
      assert.deepEqual(Object.keys(L.assumed), ["hfov", "subjectDistance"]);
      for (const k of ["rmse", "maxError", "segments"]) assert.equal(typeof L.fit[k], "number", `${key} fit.${k}`);
      for (const k of ["pan", "tilt", "roll", "zoom", "shake"]) assert.ok(L.recovered[k].confidence >= 0 && L.recovered[k].confidence <= 1, `${key} ${k}`);
      assert.ok(L.cannot.some((c) => c.startsWith("absolute distance")) && L.cannot.some((c) => c.startsWith("composition")), key);
    }
  }
  assert.ok(recipes >= 12);
});

test("a learned recipe moves the picture the way the clip moved: the signs of pan, tilt, roll and zoom", async () => {
  // a point right of and below the centre, at the subject's distance, followed through the resolved move
  const at = async (key, spec) => {
    const { seg } = await studied(key, spec);
    const move = resolveRecipe(bare(seg.recipe)), point = [0.5, 0, 1.2];
    const a = project(move, 0, point), b = project(move, move.duration, point);
    return [(b.u - a.u) * W, (b.v - a.v) * W * (20.25 / 36)];
  };
  const pan = await at("pan-linear", { pan: 0.4, ease: "linear" });
  assert.ok(pan[0] < -50 && Math.abs(pan[1]) < 2, `a pan right slides the picture left: ${pan}`);
  const tilt = await at("tilt-up", { tilt: 0.2, ease: "linear" });
  assert.ok(tilt[1] > 25 && Math.abs(tilt[0]) < 2, `a tilt up slides the picture down: ${tilt}`);
  const roll = await at("roll", { roll: 8, ease: "ease-in-out" });
  assert.ok(roll[1] > 1, `a clockwise picture carries a point on the right downward: ${roll}`);
  const zoom = await at("zoom", { zoom: 1.3, ease: "ease-in-out" });
  assert.ok(zoom[0] > 3 && zoom[1] > 2, `a zoom in carries it outward: ${zoom}`);
});

// ---- the command -----------------------------------------------------------------------------

const RUN = "import(process.argv[1]).then((m) => m.run(process.argv.slice(2))).then((c) => { process.exitCode = c; }, "
  + "(e) => { process.stderr.write(String(e.message) + '\\n'); process.exitCode = typeof e.code === 'number' ? e.code : 2; });";

/** The command as a later unit will register it: its module's run(argv), a PlError's code as the exit code. */
function study(cwd, args, env = {}) {
  const r = spawnSync(process.execPath, ["-e", RUN, pathToFileURL(COMMAND).href, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...isolatedHome(), PL_DIR: "", PL_SHOTS_DIR: "", ...env } });
  if (r.error) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function writeClip(dir, frames) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of frames) fs.writeFileSync(path.join(dir, `${String(f.index).padStart(6, "0")}.png`), encodePng(f.img));
  return dir;
}

test("study --cuts-only on a folder of frames gives the cuts and the shot lengths, and stops", () => {
  const root = tempDir("pl-study-"), clip = writeClip(path.join(root, "ref"), twoShots().frames);
  const r = study(root, [clip, "--cuts-only", "--rate", "24", "--out", path.join(root, "out"), "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.kind, "cuts");
  assert.deepEqual(doc.cuts.map((c) => [c.frame, c.t, c.kind]), [[14, 0.5833, "hard"]]);
  assert.deepEqual(doc.shots.map((s) => [s.first, s.last, s.frames]), [[0, 13, 14], [14, 25, 12]]);
  assert.deepEqual(doc.rhythm, { cuts: 1, shots: 2, unit: "seconds", meanShot: 0.5417, medianShot: 0.5417, cutsPerMinute: 55.385 });
  assert.deepEqual(fs.readdirSync(path.join(root, "out")), ["cuts.json"], "no study, no sheet, no recipe");
});

test("study writes study.json, a sheet and a recipe per shot under the state folder's runs/study/<clip>/", () => {
  const root = tempDir("pl-study-"), clip = writeClip(path.join(root, "Ref Clip"), twoShots().frames);
  const r = study(root, [clip, "--rate", "24", "--every", "1", "--hfov", "40", "--name", "ref-move", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /study: shot 1: 10 of 13 frame pairs/, "progress goes to stderr");
  const out = path.join(root, ".agents", "perceptual", "runs", "study", "Ref_Clip");
  assert.deepEqual(fs.readdirSync(out).sort(), ["segments", "study.json", "study.png"]);
  assert.deepEqual(fs.readdirSync(path.join(out, "segments")).sort(), ["1.recipe.json", "2.recipe.json"]);
  const doc = JSON.parse(fs.readFileSync(path.join(out, "study.json"), "utf8"));
  assert.deepEqual(JSON.parse(r.stdout), doc);
  assert.deepEqual(Object.keys(doc), ["schema", "kind", "input", "settings", "method", "cuts", "fast", "rhythm", "segments", "notes", "sheet", "report"]);
  assert.deepEqual(doc.input, { file: "Ref Clip", sha256: doc.input.sha256, kind: "frames", frames: 26, fps: 24, size: [W, H] });
  assert.match(doc.input.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(doc.settings, { size: 480, every: 1, analysed: [W, H], hfov: 40, subjectDistance: null, segment: null });
  assert.deepEqual(doc.segments.map((s) => [s.n, s.frames, s.status, s.kind, s.recipe]), [[1, [0, 13], "measured", "pan", path.join("segments", "1.recipe.json")], [2, [14, 25], "measured", "pan", path.join("segments", "2.recipe.json")]]);
  assert.equal(doc.segments[0].curves.pan.length, 14);
  const sheet = decodePng(fs.readFileSync(path.join(out, "study.png")));
  assert.ok(sheet.width > 600 && sheet.height > 300, `sheet ${sheet.width}x${sheet.height}`);
  const recipe = JSON.parse(fs.readFileSync(path.join(out, "segments", "1.recipe.json"), "utf8"));
  assert.equal(recipe.id, "ref-move-1");
  assert.deepEqual(recipe.learned.from, { file: "Ref Clip", sha256: doc.input.sha256, frames: [0, 13], fps: 24 });
  assert.equal(recipe.learned.recovered.pan.unit, "degrees");
  assert.deepEqual(recipe.learned.assumed, { hfov: 40, subjectDistance: null });
  assert.deepEqual(validateRecipe(bare(recipe)), []);
  assert.equal(resolveRecipe(bare(recipe)).kind, "move");

  const one = study(root, [clip, "--rate", "24", "--every", "1", "--segment", "2", "--name", "second", "--json"]);
  assert.equal(one.status, 0, one.stderr);
  assert.deepEqual(JSON.parse(one.stdout).segments.map((s) => s.n), [2]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, "segments", "2.recipe.json"), "utf8")).id, "second");
});

test("study exits 1 when no shot gives a recipe, and 2 on a usage or environment error", () => {
  const root = tempDir("pl-study-"), flat = writeClip(path.join(root, "flat"), synthClip({ frames: 8, flat: true }).frames);
  const r = study(root, [flat, "--every", "1", "--out", path.join(root, "out"), "--json"]);
  assert.equal(r.status, 1, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.segments.map((s) => [s.status, s.recipe, s.recovered.pan]), [["not-measured", null, null]]);
  assert.equal(fs.existsSync(path.join(root, "out", "segments")), false);
  assert.match(doc.notes.join(" "), /no frame rate/);

  for (const [args, message] of [[[], /give a video file or a folder of frames/], [[flat, "--focal", "35"], /--focal and --sensor go together/],
    [[flat, "--segment", "4", "--out", path.join(root, "o2")], /--segment 4: the clip has 1 shot/], [[flat, "--name", "Not An Id"], /recipe id/],
    [[path.join(root, "missing.mp4")], /no such file or folder/]]) {
    const bad = study(root, args);
    assert.equal(bad.status, 2, `${args.join(" ")}: ${bad.stderr}`);
    assert.match(bad.stderr, message);
  }
  // a video file with no ffmpeg takes the message every motion command gives
  fs.writeFileSync(path.join(root, "clip.mp4"), "not a video");
  const none = study(root, [path.join(root, "clip.mp4")], { PL_FFMPEG: path.join(root, "no-ffmpeg"), PL_FFPROBE: path.join(root, "no-ffprobe") });
  assert.equal(none.status, 2);
  assert.match(none.stderr, /needs ffmpeg, which was not found/);
  assert.equal(study(root, ["--help"]).status, 0);
});

// ---- the sources -----------------------------------------------------------------------------

test("the study draws no random number and never exits the process; its numerics read no clock and no file", () => {
  const lib = fs.readFileSync(LIB, "utf8"), command = fs.readFileSync(COMMAND, "utf8");
  for (const [name, text] of [["lib/study.mjs", lib], ["commands/study.mjs", command]]) {
    assert.equal(/process\.exit\s*\(/.test(text), false, `${name} calls process.exit`);
    assert.equal(/Math\.random/.test(text), false, `${name} draws a random number`);
  }
  assert.equal(/Date\.now|new Date|performance\.now|process\.hrtime|process\.uptime/.test(lib), false, "lib/study.mjs reads a clock");
  assert.equal(/node:fs|node:child_process|process\.(stdout|stderr|env)/.test(lib), false, "lib/study.mjs does its own I/O");
});
