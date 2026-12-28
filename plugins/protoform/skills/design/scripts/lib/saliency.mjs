// Bottom-up saliency of one screenshot: what pulls the eye, and in what order.
// The model is Itti, Koch and Niebur (1998), "A model of saliency-based visual
// attention for rapid scene analysis" (IEEE PAMI 20(11)), adapted for UI
// screenshots:
// - the screenshot is first brought to a working size (long side 512, never
//   upscaled), so a retina capture and a 1x capture read alike;
// - intensity is CIELAB L* and colour is CIELAB's two opponent axes, a* and b*,
//   in place of the paper's broadly tuned R, G, B, Y channels;
// - orientation is the energy of the Sobel gradient steered to 0, 45, 90 and
//   135 degrees, |gx cos t + gy sin t|, in place of Gabor filters;
// - each pyramid level is a Gaussian blur (sigma 1) then a 2 x 2 mean, which
//   keeps the pyramid mirror symmetric where taking every other sample would not;
// - centres are levels 1 to 3 and surrounds 2 or 3 levels coarser, and the map
//   is read at level 2: one octave finer than the paper (centres 2 to 4,
//   surrounds 3 or 4 coarser, map at level 4), because UI targets are small;
// - a centre-surround map whose raw maximum is under a noise floor is zeroed
//   before N(), so noise on a flat screen is not stretched into a peak;
// - N()'s local maxima are found by a strict 3 x 3 comparison with ties broken
//   by index, so a flat plateau counts once, not once per cell;
// - the summed map is smoothed by one cell before the order is read;
// - inhibition of return zeroes a disc and the attended proto-object (the
//   connected cells at or above half the winner, and the skirt below them as
//   far as it keeps falling), after Walther and Koch (2006), "Modeling
//   attention to salient proto-objects", in place of the paper's disc alone, so
//   a button wider than the disc is one fixation and its halo is not the next.
import { resize } from "./image.mjs";
import { labPlanes, linearPlanes } from "./color.mjs";
import { gaussianFilter, sobel } from "./filters.mjs";

/** The model's tag: reports record it, so a changed model flags its deltas. */
export const MODEL = "ikn1998-lab-octave1/1";

/** Every constant of the model. */
export const SALIENCY = Object.freeze({
  longSide: 512, // the working image's long side, in pixels
  levels: 7, // pyramid levels 0..6
  centres: Object.freeze([1, 2, 3]), // centre levels c
  deltas: Object.freeze([2, 3]), // surround s = c + delta
  outputLevel: 2, // the level the map is read at
  blur: 1, // pyramid blur sigma, in pixels of the finer level
  smooth: 1, // the final smoothing sigma, in map cells
  lightScale: 100, // L* / 100: intensity in 0..1
  opponentScale: 100, // a* / 100 and b* / 100: a saturated colour reaches about 0.5 to 1
  sobelGain: 8, // a Sobel response / 8 is the slope per pixel, so a step h peaks at h / 2
  angles: Object.freeze([0, 45, 90, 135]), // orientation channels, in degrees
  noiseFloor: 0.02, // a centre-surround map peaking under this (scaled units) is noise
  localMaxFloor: 0.1, // N() counts local maxima at or above this share of the map's range
  peaks: 8, // how many fixations attentionOrder takes by default
  peakFloor: 0.1, // it stops at a peak under this share of the first
  inhibition: 1 / 12, // inhibition-of-return radius, as a share of the map's short side
  region: 0.5, // inhibition of return also covers the connected cells at or above this share of the winner
});

/** The screenshot at working size: area-mean downscale to a long side of at most `longSide`; `scale` is working / original. */
export function workingImage(img, longSide = SALIENCY.longSide) {
  const long = Math.max(img.width, img.height);
  if (long <= longSide) return { img, scale: 1 };
  const scale = longSide / long;
  const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
  return { img: resize(img, w, h, { area: true }), scale: w / img.width };
}

/** A Gaussian pyramid: level 0 is the plane; each next level is a blur (sigma 1) then a 2 x 2 mean, sizes floored, at least 1. */
export function pyramid(plane, width, height, levels) {
  const out = [{ data: plane, width, height }];
  for (let l = 1; l < levels; l++) {
    const prev = out[l - 1];
    const blurred = gaussianFilter(prev.data, prev.width, prev.height, SALIENCY.blur);
    const w = Math.max(1, prev.width >> 1), h = Math.max(1, prev.height >> 1);
    const data = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.min(prev.height - 1, 2 * y), y1 = Math.min(prev.height - 1, 2 * y + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.min(prev.width - 1, 2 * x), x1 = Math.min(prev.width - 1, 2 * x + 1);
        data[y * w + x] = (blurred[y0 * prev.width + x0] + blurred[y0 * prev.width + x1] + blurred[y1 * prev.width + x0] + blurred[y1 * prev.width + x1]) / 4;
      }
    }
    out.push({ data, width: w, height: h });
  }
  return out;
}

// For each output index along one axis: the two source indices and the weight of the second.
function taps(n, tn) {
  const lo = new Int32Array(tn), hi = new Int32Array(tn), t = new Float32Array(tn);
  const k = n / tn;
  for (let i = 0; i < tn; i++) {
    const s = Math.min(n - 1, Math.max(0, (i + 0.5) * k - 0.5));
    lo[i] = Math.floor(s); hi[i] = Math.min(n - 1, lo[i] + 1); t[i] = s - lo[i];
  }
  return { lo, hi, t };
}

/** Bilinear resampling of a float plane to tw x th, pixel centres aligned, the border clamped. */
export function resample(plane, w, h, tw, th) {
  if (w === tw && h === th) return Float32Array.from(plane);
  const X = taps(w, tw), Y = taps(h, th);
  const out = new Float32Array(tw * th);
  for (let y = 0; y < th; y++) {
    const r0 = Y.lo[y] * w, r1 = Y.hi[y] * w, ty = Y.t[y];
    for (let x = 0; x < tw; x++) {
      const a = X.lo[x], b = X.hi[x], tx = X.t[x];
      const top = plane[r0 + a] + (plane[r0 + b] - plane[r0 + a]) * tx;
      const bottom = plane[r1 + a] + (plane[r1 + b] - plane[r1 + a]) * tx;
      out[y * tw + x] = top + (bottom - top) * ty;
    }
  }
  return out;
}

/** The centre-surround difference |level c - level s brought to level c's size|. */
export function centreSurround(pyr, c, s) {
  const { data, width, height } = pyr[c];
  const surround = resample(pyr[s].data, pyr[s].width, pyr[s].height, width, height);
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = Math.abs(data[i] - surround[i]);
  return { data: out, width, height };
}

/**
 * The paper's N(): the map scaled to 0..1, then multiplied by (1 - m)^2, where m
 * is the mean of its 3 x 3 local maxima other than the global maximum that are
 * at least the local-max floor (0 when there are none). A map with one peak
 * keeps it; a map with many equal peaks loses them all. Ties are broken by
 * index, so a plateau counts once. An empty map stays empty.
 */
export function normalise(map, width, height) {
  let lo = Infinity, hi = -Infinity, arg = 0;
  for (let i = 0; i < map.length; i++) {
    const v = map[i];
    if (v < lo) lo = v;
    if (v > hi) { hi = v; arg = i; }
  }
  const out = new Float32Array(map.length);
  const range = hi - lo;
  if (!(range > 0)) return out;
  for (let i = 0; i < map.length; i++) out[i] = (map[i] - lo) / range;
  let sum = 0, n = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, v = out[i];
    if (i === arg || v < SALIENCY.localMaxFloor) continue;
    let peak = true;
    for (let dy = -1; dy <= 1 && peak; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if ((dx === 0 && dy === 0) || xx < 0 || xx >= width) continue;
        const j = yy * width + xx, u = out[j];
        // a neighbour beats this cell when it is higher, or equal and earlier
        if (u > v || (u === v && j < i)) { peak = false; break; }
      }
    }
    if (peak) { sum += v; n++; }
  }
  const m = n ? sum / n : 0;
  const gain = (1 - m) * (1 - m);
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return out;
}

// The sum of N() of a pyramid's six centre-surround maps at the output size; `live` says whether any passed the noise floor.
function acrossScales(pyr, tw, th) {
  const sum = new Float32Array(tw * th);
  let live = false;
  for (const c of SALIENCY.centres) for (const d of SALIENCY.deltas) {
    const cs = centreSurround(pyr, c, c + d);
    let peak = 0;
    for (let i = 0; i < cs.data.length; i++) if (cs.data[i] > peak) peak = cs.data[i];
    if (peak < SALIENCY.noiseFloor) continue;
    live = true;
    const n = normalise(resample(cs.data, cs.width, cs.height, tw, th), tw, th);
    for (let i = 0; i < sum.length; i++) sum[i] += n[i];
  }
  return { sum, live };
}

const scaled = (plane, k) => { const out = new Float32Array(plane.length); for (let i = 0; i < plane.length; i++) out[i] = plane[i] / k; return out; };

/**
 * The saliency map of a screenshot. `map` is width x height cells at level 2 of
 * the working pyramid (128 x 80 for a 16:10 screen), scaled to 0..1. `scale` is
 * map cells per original pixel along x (width / the image's width): a 0..1 box
 * maps onto the map by multiplying by width and height. `flat` is true when every
 * centre-surround map fell under the noise floor; the map is then all zeros.
 *
 * Features are scaled to comparable units first: intensity L* / 100, colour
 * a* / 100 and b* / 100 as two maps (the paper's red-green and blue-yellow
 * pair), orientation the steered slope of L* / 100 per pixel. Colour sums N()
 * of both opponent maps; orientation sums N() of each angle's sum, as the paper
 * does; the three conspicuity maps are each put through N() and averaged.
 */
export function saliencyMap(img) {
  const { img: work } = workingImage(img);
  const { width, height } = work;
  const [L, A, B] = labPlanes(linearPlanes(work));
  const levels = SALIENCY.levels;
  const light = pyramid(scaled(L, SALIENCY.lightScale), width, height, levels);
  const red = pyramid(scaled(A, SALIENCY.opponentScale), width, height, levels);
  const blue = pyramid(scaled(B, SALIENCY.opponentScale), width, height, levels);
  const out = light[SALIENCY.outputLevel], tw = out.width, th = out.height, n = tw * th;

  // Orientation at each level from that level of the intensity pyramid, as the paper filters each level.
  const grads = light.map(({ data, width: w, height: h }) => ({ gx: sobel(data, w, h, 1), gy: sobel(data, w, h, 0), w, h }));
  const oriented = SALIENCY.angles.map((deg) => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    return grads.map(({ gx, gy, w, h }) => {
      const data = new Float32Array(w * h);
      for (let i = 0; i < data.length; i++) data[i] = Math.abs(gx[i] * c + gy[i] * s) / SALIENCY.sobelGain;
      return { data, width: w, height: h };
    });
  });

  const I = acrossScales(light, tw, th);
  const rg = acrossScales(red, tw, th), by = acrossScales(blue, tw, th);
  const C = new Float32Array(n);
  for (let i = 0; i < n; i++) C[i] = rg.sum[i] + by.sum[i];
  const O = new Float32Array(n);
  let orientLive = false;
  for (const pyr of oriented) {
    const a = acrossScales(pyr, tw, th);
    if (!a.live) continue;
    orientLive = true;
    const na = normalise(a.sum, tw, th);
    for (let i = 0; i < n; i++) O[i] += na[i];
  }

  const flat = !(I.live || rg.live || by.live || orientLive);
  const map = new Float32Array(n);
  if (flat) return { map, width: tw, height: th, scale: tw / img.width, flat };
  const nI = normalise(I.sum, tw, th), nC = normalise(C, tw, th), nO = normalise(O, tw, th);
  for (let i = 0; i < n; i++) map[i] = (nI[i] + nC[i] + nO[i]) / 3;
  const smooth = gaussianFilter(map, tw, th, SALIENCY.smooth);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { if (smooth[i] < lo) lo = smooth[i]; if (smooth[i] > hi) hi = smooth[i]; }
  const range = hi - lo;
  for (let i = 0; i < n; i++) map[i] = range > 0 ? (smooth[i] - lo) / range : 0;
  return { map, width: tw, height: th, scale: tw / img.width, flat };
}

/**
 * The order the eye visits a saliency map: winner-take-all with inhibition of
 * return. Take the highest cell (the lowest index on a tie) and record it; zero
 * a disc of `radius` cells around it and, after Walther and Koch (2006), the
 * attended proto-object: the 8-connected cells around it at or above `region`
 * times its value, and the skirt below them as far as it keeps falling. One
 * large button is then one fixation, not one per end, and its halo does not
 * come back as the next peaks. Repeat up to `count` times; stop at a zero or
 * at a maximum under `floor` times the first. Each peak is { x, y, value, at }
 * in map cells, with `at` the cell's centre as 0..1 fractions of the map. The
 * map passed in is not changed.
 */
export function attentionOrder(map, width, height, { count = SALIENCY.peaks, radius, floor = SALIENCY.peakFloor, region = SALIENCY.region } = {}) {
  const r = Math.max(1, radius ?? SALIENCY.inhibition * Math.min(width, height));
  const work = Float32Array.from(map);
  const stack = new Int32Array(work.length), seen = new Float32Array(work.length);
  const peaks = [];
  const reach = Math.ceil(r), r2 = r * r;
  while (peaks.length < count) {
    let arg = 0, best = -Infinity;
    for (let i = 0; i < work.length; i++) if (work[i] > best) { best = work[i]; arg = i; }
    if (!(best > 0) || (peaks.length && best < floor * peaks[0].value)) break;
    const x = arg % width, y = (arg - x) / width;
    peaks.push({ x, y, value: best, at: [(x + 0.5) / width, (y + 0.5) / height] });
    // The proto-object: flood the cells at or above region x the winner, then
    // down its skirt (a cell no higher than the one it is reached from), so the
    // flood never climbs another object's hill. `seen` holds each cell's value
    // as it was when the flood took it, the height the next step compares with.
    const cut = region * best;
    let top = 0;
    seen[arg] = best; stack[top++] = arg; work[arg] = 0;
    while (top) {
      const i = stack[--top], cx = i % width, cy = (i - cx) / width, from = seen[i];
      for (let yy = Math.max(0, cy - 1); yy <= Math.min(height - 1, cy + 1); yy++) {
        for (let xx = Math.max(0, cx - 1); xx <= Math.min(width - 1, cx + 1); xx++) {
          const j = yy * width + xx, v = work[j];
          if (v > 0 && (v >= cut || v <= from)) { seen[j] = v; work[j] = 0; stack[top++] = j; }
        }
      }
    }
    for (let yy = Math.max(0, y - reach); yy <= Math.min(height - 1, y + reach); yy++) {
      for (let xx = Math.max(0, x - reach); xx <= Math.min(width - 1, x + reach); xx++) {
        if ((xx - x) ** 2 + (yy - y) ** 2 <= r2) work[yy * width + xx] = 0;
      }
    }
  }
  return peaks;
}
