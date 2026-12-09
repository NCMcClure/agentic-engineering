// design's saliency model: what pulls the eye on a screenshot, in what order.
// Behaviour on computed screens (a lone button wins, twelve equal tiles share
// the eye, one loud tile pops out, a big block out-shouts a faint target, a
// flat page has nothing to look at), the invariants of the order (decreasing,
// spaced, deterministic, mirror and scale stable), and the pieces with closed
// forms (pyramid sizes, a resampled ramp, N() on spikes, the working size).
import assert from "node:assert/strict";
import test from "node:test";
import { performance } from "node:perf_hooks";
import { CTA, lone, mirrored, pixels, screen, shouted, speckled, tiles, upscaled } from "./design-ui-fixtures.mjs";

import {
  MODEL, SALIENCY, attentionOrder, normalise, pyramid, resample, saliencyMap, workingImage,
} from "../../../plugins/agentic-engineering/skills/design/scripts/lib/saliency.mjs";

const W = 640, H = 400;

// The map, its peaks, and the radius the peaks were spaced by.
function look(img) {
  const s = saliencyMap(img);
  const radius = Math.max(1, SALIENCY.inhibition * Math.min(s.width, s.height));
  return { ...s, radius, peaks: attentionOrder(s.map, s.width, s.height) };
}

// A peak is in a box when its 0..1 point lies in the box grown by half the inhibition radius.
function inBox(peak, [x0, y0, x1, y1], { width, height, radius }) {
  const gx = radius / 2 / width, gy = radius / 2 / height;
  const [fx, fy] = peak.at;
  return fx >= x0 - gx && fx <= x1 + gx && fy >= y0 - gy && fy <= y1 + gy;
}

// The share of the map's total saliency inside a 0..1 box.
function share({ map, width, height }, box) {
  const [x0, y0, x1, y1] = pixels(box, width, height);
  let inside = 0, total = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const v = map[y * width + x];
    total += v;
    if (x >= x0 && x < x1 && y >= y0 && y < y1) inside += v;
  }
  return total > 0 ? inside / total : 0;
}

const strong = (peaks) => peaks.filter((p) => p.value >= 0.5 * peaks[0].value);

test("the model carries a tag and one frozen table of constants", () => {
  assert.equal(MODEL, "ikn1998-lab-octave1/1");
  assert.ok(Object.isFrozen(SALIENCY));
  assert.equal(SALIENCY.longSide, 512);
  assert.equal(SALIENCY.levels, 7);
  assert.deepEqual([...SALIENCY.centres], [1, 2, 3]);
  assert.deepEqual([...SALIENCY.deltas], [2, 3]);
  assert.equal(SALIENCY.inhibition, 1 / 12);
});

test("a lone saturated button is the first thing looked at, and the only strong one", () => {
  const s = look(lone(W, H));
  assert.ok(s.peaks.length >= 1);
  assert.ok(inBox(s.peaks[0], CTA, s), `peak 1 at ${s.peaks[0].at}`);
  // The button is wider than two inhibition discs and its two ends are the
  // map's brightest cells; inhibition of return takes the whole proto-object,
  // so the button is one fixation and nothing else on the page is strong.
  assert.equal(strong(s.peaks).length, 1);
});

test("twelve identical loud tiles split the eye: many strong peaks, a small share each", () => {
  const { img, boxes } = tiles(W, H);
  const s = look(img);
  assert.ok(strong(s.peaks).length > 5, `strong peaks: ${strong(s.peaks).length}`);
  const ctaShare = share(look(lone(W, H)), CTA);
  const most = Math.max(...boxes.map((b) => share(s, b)));
  assert.ok(most <= ctaShare / 3, `tile share ${most} vs button share ${ctaShare}`);
});

test("one loud tile among eleven grey ones pops out first", () => {
  const { img, boxes } = tiles(W, H, { odd: 5 });
  const s = look(img);
  assert.ok(inBox(s.peaks[0], boxes[5], s), `peak 1 at ${s.peaks[0].at}`);
});

test("a large saturated block out-shouts a faint target", () => {
  const { img, target, block } = shouted(W, H);
  const s = look(img);
  assert.ok(inBox(s.peaks[0], block, s), `peak 1 at ${s.peaks[0].at}`);
  // The page holds two things, so the target may be the second fixation; being
  // out-shouted is in the values: nothing but the block is strong, and the
  // target, wherever it falls in the order, has under a quarter of the block's pull.
  assert.equal(strong(s.peaks).length, 1);
  for (const p of s.peaks.slice(1)) if (inBox(p, target, s)) assert.ok(p.value < 0.25 * s.peaks[0].value, `target at ${p.value}`);
});

test("a flat page, and the same page with one level of noise, has nothing to look at", () => {
  for (const img of [screen(W, H), speckled(screen(W, H), 1)]) {
    const s = look(img);
    assert.ok(s.flat || s.peaks.length === 0, `flat ${s.flat}, peaks ${s.peaks.length}`);
    assert.ok(s.map.every((v) => Number.isFinite(v)), "no NaN in the map");
  }
});

test("N() keeps a lone spike at 1 and zeroes ten equal spikes", () => {
  const w = 40, h = 30;
  const one = new Float32Array(w * h);
  one[15 * w + 20] = 5;
  const n1 = normalise(one, w, h);
  assert.equal(n1[15 * w + 20], 1);
  assert.equal(Math.max(...n1), 1);

  const ten = new Float32Array(w * h);
  for (let k = 0; k < 10; k++) ten[(3 + 2 * (k % 5)) * w + 4 + 8 * Math.floor(k / 5) * 2] = 5;
  const n10 = normalise(ten, w, h);
  assert.ok(Math.max(...n10) <= 1e-6, `ten spikes left at ${Math.max(...n10)}`);

  assert.ok(normalise(new Float32Array(w * h), w, h).every((v) => v === 0), "an empty map stays empty, no NaN");
});

test("the order is non-increasing and its peaks are at least the radius apart", () => {
  for (const img of [tiles(W, H).img, tiles(W, H, { odd: 5 }).img, shouted(W, H).img]) {
    const s = look(img);
    for (let i = 1; i < s.peaks.length; i++) assert.ok(s.peaks[i].value <= s.peaks[i - 1].value);
    for (let i = 0; i < s.peaks.length; i++) for (let j = i + 1; j < s.peaks.length; j++) {
      const d = Math.hypot(s.peaks[i].x - s.peaks[j].x, s.peaks[i].y - s.peaks[j].y);
      assert.ok(d >= s.radius, `peaks ${i} and ${j} are ${d} apart, radius ${s.radius}`);
    }
  }
});

test("attentionOrder stops at the floor and leaves the map it was given alone", () => {
  const w = 20, h = 20, map = new Float32Array(w * h);
  map[5 * w + 5] = 1; map[15 * w + 15] = 0.05;
  const before = Float32Array.from(map);
  const peaks = attentionOrder(map, w, h, { radius: 3 });
  assert.equal(peaks.length, 1);
  assert.deepEqual({ x: peaks[0].x, y: peaks[0].y, value: peaks[0].value }, { x: 5, y: 5, value: 1 });
  assert.deepEqual(map, before);
  assert.deepEqual(attentionOrder(new Float32Array(w * h), w, h), []);
});

test("inhibition of return takes the attended object whole, and never climbs onto the next", () => {
  const w = 60, h = 20, map = new Float32Array(w * h);
  // one object with two bright ends joined above half their height, and a lower object apart from it
  const bump = (cx, cy, s, a) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) map[y * w + x] += a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s)); };
  bump(8, 10, 2, 1); bump(18, 10, 2, 1); bump(13, 10, 3, 0.7); bump(45, 10, 2, 0.6);
  const peaks = attentionOrder(map, w, h, { radius: 2 });
  assert.equal(peaks.length, 2, `peaks at ${peaks.map((p) => p.x)}`);
  assert.ok(peaks[0].x < 20 && peaks[1].x === 45, `peaks at ${peaks.map((p) => p.x)}`);
  assert.ok(Math.abs(peaks[1].value - 0.6) < 0.01, `the second object kept its height: ${peaks[1].value}`);
});

test("two runs give the same answer", () => {
  const { img } = shouted(W, H);
  assert.deepEqual(look(img), look(img));
});

test("a mirrored screen mirrors the first peak", () => {
  const { img } = shouted(W, H);
  const a = look(img), b = look(mirrored(img));
  assert.ok(Math.abs(b.peaks[0].at[0] - (1 - a.peaks[0].at[0])) <= 1 / a.width + 1e-9, `${a.peaks[0].at[0]} vs ${b.peaks[0].at[0]}`);
});

test("a retina capture of the same screen gives the same order and share", () => {
  const img = lone(W, H);
  const a = look(img), b = look(upscaled(img, 2));
  assert.equal(b.width, a.width);
  assert.equal(b.peaks.length, a.peaks.length);
  a.peaks.forEach((p, i) => assert.ok(Math.hypot(p.x - b.peaks[i].x, p.y - b.peaks[i].y) <= 2, `peak ${i} moved`));
  const sa = share(a, CTA), sb = share(b, CTA);
  assert.ok(Math.abs(sa - sb) <= 0.1 * sa, `${sa} vs ${sb}`);
});

test("pyramid halves each level and resample is exact on a ramp", () => {
  const w = 512, h = 320;
  const plane = new Float32Array(w * h).fill(0.5);
  const pyr = pyramid(plane, w, h, 7);
  assert.deepEqual(pyr.map((l) => [l.width, l.height]), [[512, 320], [256, 160], [128, 80], [64, 40], [32, 20], [16, 10], [8, 5]]);
  assert.equal(pyr[0].data, plane);

  const rw = 64, rh = 8, ramp = new Float32Array(rw * rh);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) ramp[y * rw + x] = x;
  for (const [tw, th] of [[128, 16], [32, 4], [96, 5]]) {
    const out = resample(ramp, rw, rh, tw, th);
    const k = rw / tw;
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const sx = (x + 0.5) * k - 0.5;
      if (sx < 0 || sx > rw - 1) continue; // the border clamps
      assert.ok(Math.abs(out[y * tw + x] - sx) < 1e-4, `${tw}x${th} at ${x}: ${out[y * tw + x]} vs ${sx}`);
    }
  }
});

test("workingImage never upscales and caps the long side", () => {
  const small = screen(300, 200);
  const a = workingImage(small);
  assert.equal(a.scale, 1);
  assert.equal(a.img, small);
  const b = workingImage(screen(1440, 900));
  assert.deepEqual([b.img.width, b.img.height], [512, 320]);
  assert.equal(b.scale, 512 / 1440);
  const c = workingImage(screen(400, 1600));
  assert.deepEqual([c.img.width, c.img.height], [128, 512]);
});

test("a 1440 x 900 screen is read in under 5 s", () => {
  const { img } = tiles(1440, 900);
  const t0 = performance.now();
  const s = saliencyMap(img);
  const peaks = attentionOrder(s.map, s.width, s.height);
  const ms = performance.now() - t0;
  assert.ok(peaks.length > 0);
  assert.ok(ms < 5000, `${ms.toFixed(0)} ms`);
});
