// The reference study: what a camera did in a clip, measured from the dense
// optical flow of its frames, and written as a recipe that says what could not
// be recovered. Pure numerics: frames arrive as luma planes from a caller, and
// nothing here reads a file, the clock, or a random number, so a clip studied
// twice gives the same recipe.
//
// The method, in order: cuts (a spike in the 4 x 4 luma signature distance
// against its local median, confirmed by what is left after motion
// compensation and by a change in the picture's structure, so a ramp in
// brightness alone is no cut); per frame pair a four-parameter similarity about the frame
// centre fitted to the flow from a least-median start by reweighted least squares, so a moving subject
// becomes an outlier; parallax from the residual on a 3 x 3 grid; the rates
// integrated to pan, tilt, roll and log-zoom curves; one cubic bezier per
// curve, split up to four pieces; a kind; and a recipe with a `learned` block.
//
// Conventions. Image coordinates: x right, y down, in analysed pixels. Pan is
// positive when the camera turns right (the picture moves left), tilt when it
// looks up (the picture moves down), both in widths of the frame as it was at
// the segment's start. Roll is positive when the picture turns clockwise, which
// is the format's positive roll. Zoom is a ratio: above 1 the picture grows.
import { bezierY, DEFAULT_SENSOR, DEFAULT_START, EASINGS, resolveRecipe } from "./camera.mjs";
import { bilinear, denseFlow, FLOW } from "./flow.mjs";

export const STUDY = Object.freeze({
  trials: 200, // two-sample models tried for the least median of squares start
  rounds: 6, // reweighting rounds of the similarity fit
  tukey: 3, // residuals past this many sigma weigh nothing: tight, since the aim is one layer and not every sample
  sigmaFloor: 0.03, // px: the residual scale never falls under the flow's own noise
  minKnown: 0.05, // under this share of measurable samples a pair is not measured
  minSamples: 60,
  margin: 0.07, // of the short side, left out at each border, where the flow's window runs off the frame
  matchTracked: 0.6, // correlation after compensation under which a pair was not followed
  fastPixels: 14, // analysed px a pair past which the flow starts to fall short
  cutRatio: 4, cutFloor: 0.004, cutWindow: 8, cutMatch: 0.5,
  softLinearity: 0.35, softChange: 0.002, softRun: 3, softGain: 1.5,
  fitTolerance: 0.04, maxPieces: 4, minPiece: 4, holdShare: 0.02,
  snap: 0.012, snapPoints: 0.06, straight: 0.015,
  panMin: 0.01, rollMin: 0.3, zoomMin: 0.01, explained: 0.6,
  parallaxMin: 0.12, parallaxExplained: 0.75, parallaxPixels: 0.05,
  shakeMin: 0.0015, shakeRollMin: 0.08, shakeCrossings: 3, shakeOfMove: 0.005,
  whipRate: 1.0, // frame-widths a second
  nominalFocal: 35, // mm on the default sensor: the lens a recipe carries when no field of view was given
  assumedFps: 24,
});

/** The standing limit of the motion fit, said in every measured result: it cannot tell a frame-filling subject from the camera. */
export const DOMINANT_SUBJECT = "whether the camera or the subject moved, when the subject fills most of the frame: the largest region that moves as one is taken as the background, "
  + "so a subject that large reads as camera motion. Check the sheet's arrows against the clip before using the recipe";

const R2D = 180 / Math.PI;
const round = (v, n = 5) => (v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(n)));
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const mean = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
const rms = (a) => Math.sqrt(mean(Array.from(a, (v) => v * v)));

function medianOf(values) {
  const a = Float64Array.from(values).sort();
  if (!a.length) return 0;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// ---- frame statistics and cuts ---------------------------------------------------------------

/** Mean luma of an n x n grid of a plane: brightness by place, the thing a cut changes all at once. */
export function lumaSignature(plane, w, h, n = 4) {
  const out = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    let s = 0, c = 0;
    for (let y = Math.floor((i * h) / n); y < Math.floor(((i + 1) * h) / n); y++) {
      for (let x = Math.floor((j * w) / n); x < Math.floor(((j + 1) * w) / n); x++) { s += plane[y * w + x]; c++; }
    }
    out[i * n + j] = c ? s / c : 0;
  }
  return out;
}

const meanAbsDiff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

/**
 * How straight a line three frames in a row lie on, pixel by pixel: |a - 2b + c| over |c - a|, 0 when b is the
 * mean of its neighbours (a dissolve, a fade), about 1 and above for motion over texture and for noise.
 * Returns { linearity, change }, `change` the mean luma step a frame.
 */
export function linearity(a, b, c) {
  let second = 0, first = 0, n = 0;
  for (let i = 0; i < a.length; i += 2) { second += Math.abs(a[i] - 2 * b[i] + c[i]); first += Math.abs(c[i] - a[i]); n++; }
  return { linearity: first > 1e-9 ? second / first : 1, change: first / (2 * n) };
}

/**
 * Where a clip might cut, from its per-pair signature distances `d` (d[k] between frames k and k + 1) and its
 * per-frame `lin` and `change` (null at both ends): { hard: [k], fast: [[k0, k1]], soft: [[j0, j1]] }. A hard
 * candidate stands alone above cutRatio times the median of its neighbours; candidates side by side are one
 * stretch too fast to follow, not cuts; a soft candidate is a run of frames each the mean of its neighbours.
 * Every candidate still has to be confirmed against the motion (confirmCut, confirmSoft).
 */
export function cutCandidates({ d, lin = [], change = [] }, opts = {}) {
  const o = { ...STUDY, ...opts };
  const spike = [];
  for (let k = 0; k < d.length; k++) {
    const near = [];
    for (let i = Math.max(0, k - o.cutWindow); i <= Math.min(d.length - 1, k + o.cutWindow); i++) if (i !== k) near.push(d[i]);
    spike.push(d[k] > Math.max(o.cutFloor, o.cutRatio * medianOf(near)));
  }
  const hard = [], fast = [];
  for (let k = 0; k < d.length; k++) {
    if (!spike[k]) continue;
    let e = k;
    while (e + 1 < d.length && spike[e + 1]) e++;
    if (e === k) hard.push(k); else fast.push([k, e]);
    k = e;
  }
  const soft = [];
  const isSoft = (j) => lin[j] !== null && lin[j] !== undefined && lin[j] < o.softLinearity && change[j] > o.softChange;
  for (let j = 0; j < lin.length; j++) {
    if (!isSoft(j)) continue;
    let e = j;
    while (e + 1 < lin.length && isSoft(e + 1)) e++;
    if (e - j + 1 >= o.softRun) soft.push([j, e]);
    j = e;
  }
  return { hard, fast, soft };
}

// ---- one frame pair --------------------------------------------------------------------------

function solve4(m, r) {
  const a = m.map((row, i) => [...row, r[i]]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let i = c + 1; i < 4; i++) if (Math.abs(a[i][c]) > Math.abs(a[p][c])) p = i;
    if (Math.abs(a[p][c]) < 1e-12) return null;
    [a[c], a[p]] = [a[p], a[c]];
    for (let i = 0; i < 4; i++) {
      if (i === c) continue;
      const f = a[i][c] / a[c][c];
      for (let j = c; j < 5; j++) a[i][j] -= f * a[c][j];
    }
  }
  return a.map((row, i) => row[4] / row[i]);
}

/** A 32-bit integer hash (the lowbias32 mixer): the fit's only source of "random" pairs, so it draws the same ones every time. */
function mix32(a) {
  a = Math.imul(a ^ (a >>> 16), 0x7feb352d);
  a = Math.imul(a ^ (a >>> 15), 0x846ca68b);
  return (a ^ (a >>> 16)) >>> 0;
}

/**
 * The similarity that best explains a flow field: a point at (X, Y) from the frame centre moves by
 * (a X - b Y + tx, b X + a Y + ty). It starts from the least median of squares over `trials` models, each
 * the exact similarity through two samples picked by a fixed hash: the model whose median residual is
 * smallest is one most of the frame agrees with, even when a third of it moves its own way. From there,
 * least squares weighted by the flow's confidence and, over `rounds` rounds, by Tukey's biweight of each
 * sample's residual, so whatever moves on its own stops counting. Returns null when too little of the frame can be
 * measured (flat colour, straight edges): a pair like that is not measured, never still.
 * Otherwise { tx, ty, a, b, rot (degrees, clockwise), logScale, inliers, known, sigma }.
 */
export function fitSimilarity(flow, opts = {}) {
  const o = { ...STUDY, minConfidence: FLOW.minConfidence, ...opts };
  const { u, v, confidence, width: w, height: h } = flow;
  const m = Math.max(4, Math.round(o.margin * Math.min(w, h))), stride = Math.max(1, Math.floor(Math.min(w, h) / 90));
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const X = [], Y = [], U = [], V = [], C = [];
  let total = 0;
  for (let y = m; y < h - m; y += stride) for (let x = m; x < w - m; x += stride) {
    total++;
    const i = y * w + x, c = confidence[i];
    if (!(c >= o.minConfidence)) continue;
    X.push(x - cx); Y.push(y - cy); U.push(u[i]); V.push(v[i]); C.push(c / (c + 10 * o.minConfidence));
  }
  const n = X.length, known = total ? n / total : 0;
  if (n < o.minSamples || known < o.minKnown) return null;
  let tx = medianOf(U), ty = medianOf(V), a = 0, b = 0, sigma = o.sigmaFloor;
  const every = Math.max(1, Math.floor(n / 600)), part = new Float64Array(Math.ceil(n / every));
  const medianResidual = (ma, mb, mx, my) => {
    for (let i = 0, k = 0; i < n; i += every, k++) part[k] = Math.hypot(U[i] - (ma * X[i] - mb * Y[i] + mx), V[i] - (mb * X[i] + ma * Y[i] + my));
    return medianOf(part);
  };
  let least = medianResidual(a, b, tx, ty);
  const apart = (0.2 * Math.min(w, h)) ** 2;
  for (let t = 0; t < o.trials; t++) {
    const i = mix32(2 * t + 1) % n, j = mix32(2 * t + 2) % n, dX = X[j] - X[i], dY = Y[j] - Y[i], d2 = dX * dX + dY * dY;
    if (d2 < apart) continue; // two samples side by side say nothing of turn or growth
    const dU = U[j] - U[i], dV = V[j] - V[i], ma = (dU * dX + dV * dY) / d2, mb = (dV * dX - dU * dY) / d2;
    const mx = U[i] - (ma * X[i] - mb * Y[i]), my = V[i] - (mb * X[i] + ma * Y[i]), m = medianResidual(ma, mb, mx, my);
    if (m < least) { least = m; a = ma; b = mb; tx = mx; ty = my; }
  }
  const e = new Float64Array(n);
  const residuals = () => { for (let i = 0; i < n; i++) e[i] = Math.hypot(U[i] - (a * X[i] - b * Y[i] + tx), V[i] - (b * X[i] + a * Y[i] + ty)); };
  for (let r = 0; r < o.rounds; r++) {
    residuals();
    // the residual is a length, so its median is 1.1774 sigma of each component (Rayleigh), not 0.6745
    sigma = Math.max(o.sigmaFloor, medianOf(e) / 1.1774);
    const lim = o.tukey * sigma;
    let sw = 0, sx = 0, sy = 0, sr = 0, su = 0, sv = 0, sd = 0, sc = 0;
    for (let i = 0; i < n; i++) {
      if (e[i] >= lim) continue;
      const q = 1 - (e[i] / lim) ** 2, k = C[i] * q * q;
      sw += k; sx += k * X[i]; sy += k * Y[i]; sr += k * (X[i] * X[i] + Y[i] * Y[i]);
      su += k * U[i]; sv += k * V[i]; sd += k * (X[i] * U[i] + Y[i] * V[i]); sc += k * (X[i] * V[i] - Y[i] * U[i]);
    }
    const s = solve4([[sr, 0, sx, sy], [0, sr, -sy, sx], [sx, -sy, sw, 0], [sy, sx, 0, sw]], [sd, sc, su, sv]);
    if (!s) return null;
    [a, b, tx, ty] = s;
  }
  residuals();
  const lim = Math.max(3 * sigma, 0.15);
  let inl = 0;
  for (let i = 0; i < n; i++) if (e[i] < lim) inl++;
  return { tx, ty, a, b, rot: Math.atan2(b, 1 + a) * R2D, logScale: Math.log(Math.hypot(1 + a, b)), inliers: inl / n, known, sigma };
}

/**
 * How well a model explains a pair of frames: frame b read where the model sends each pixel of a, against a.
 * { match (their correlation, null on flat frames), after and before (mean luma difference with and without
 * the compensation), gain (before / after) }. A cut cannot be explained by any camera motion, so its match
 * stays low; a dissolve changes the picture without moving it, so its gain stays near 1.
 */
export function matchAfter(a, b, w, h, model, opts = {}) {
  const o = { ...STUDY, ...opts };
  const m = Math.max(4, Math.round(o.margin * Math.min(w, h))), cx = (w - 1) / 2, cy = (h - 1) / 2;
  const { a: ma = 0, b: mb = 0, tx = 0, ty = 0 } = model ?? {};
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, after = 0, before = 0;
  for (let y = m; y < h - m; y += 2) for (let x = m; x < w - m; x += 2) {
    const X = x - cx, Y = y - cy, px = x + ma * X - mb * Y + tx, py = y + mb * X + ma * Y + ty;
    if (px < 0 || py < 0 || px > w - 1 || py > h - 1) continue;
    const p = a[y * w + x], q = bilinear(b, w, h, px, py);
    n++; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q;
    after += Math.abs(p - q); before += Math.abs(p - b[y * w + x]);
  }
  if (n < 16) return { match: null, after: null, before: null, gain: null, overlap: 0 };
  const va = saa / n - (sa / n) ** 2, vb = sbb / n - (sb / n) ** 2, cov = sab / n - (sa / n) * (sb / n);
  return { match: va > 1e-7 && vb > 1e-7 ? cov / Math.sqrt(va * vb) : null, after: after / n, before: before / n,
    gain: before / n / Math.max(after / n, 1e-4), overlap: n };
}

/**
 * The whole-picture shift that best lines frame b up with frame a, searched outright on small copies of the
 * two (about 56 px wide, every shift up to 0.6 of the frame each way, at least 40 % of the picture shared):
 * { dx, dy (analysed px), match (their correlation over the shared part) }. The flow cannot follow a whip, so
 * this is what tells a frame that jumped a long way from a frame of another shot. It is used to refuse a cut,
 * never as a measurement.
 */
export function coarseShift(a, b, w, h) {
  const f = Math.max(1, Math.round(w / 56)), dw = Math.floor(w / f), dh = Math.floor(h / f);
  const small = (p) => {
    const out = new Float32Array(dw * dh);
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      let s = 0;
      for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) s += p[(y * f + yy) * w + x * f + xx];
      out[y * dw + x] = s / (f * f);
    }
    return out;
  };
  const A = small(a), B = small(b), rx = Math.floor(0.6 * dw), ry = Math.floor(0.6 * dh);
  let best = { dx: 0, dy: 0, match: -1 };
  for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) {
    const x0 = Math.max(0, -dx), x1 = Math.min(dw, dw - dx), y0 = Math.max(0, -dy), y1 = Math.min(dh, dh - dy), n = (x1 - x0) * (y1 - y0);
    if (n < 0.4 * dw * dh) continue;
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const p = A[y * dw + x], q = B[(y + dy) * dw + x + dx];
      sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q;
    }
    const va = saa / n - (sa / n) ** 2, vb = sbb / n - (sb / n) ** 2;
    if (va < 1e-7 || vb < 1e-7) continue;
    const m = (sab / n - (sa / n) * (sb / n)) / Math.sqrt(va * vb);
    if (m > best.match) best = { dx: dx * f, dy: dy * f, match: m };
  }
  return best;
}

/**
 * What the model leaves unexplained in each cell of a 3 x 3 grid: [{ rx, ry, share }] in reading order, the
 * median residual of the cell's measurable samples. A median, because the strip a move brings into the frame
 * has no true flow and must not read as a layer of its own.
 */
function residualGrid(flow, model, minConfidence, margin) {
  const { u, v, confidence, width: w, height: h } = flow, cx = (w - 1) / 2, cy = (h - 1) / 2;
  const m = Math.max(4, Math.round(margin * Math.min(w, h))), stride = Math.max(1, Math.floor(Math.min(w, h) / 90));
  const cells = Array.from({ length: 9 }, () => ({ rx: [], ry: [], of: 0 }));
  for (let y = m; y < h - m; y += stride) for (let x = m; x < w - m; x += stride) {
    const c = cells[Math.min(2, Math.floor((3 * y) / h)) * 3 + Math.min(2, Math.floor((3 * x) / w))], i = y * w + x;
    c.of++;
    if (!(confidence[i] >= minConfidence)) continue;
    const X = x - cx, Y = y - cy;
    c.rx.push(u[i] - (model.a * X - model.b * Y + model.tx)); c.ry.push(v[i] - (model.b * X + model.a * Y + model.ty));
  }
  return cells.map((c) => ({ rx: medianOf(c.rx), ry: medianOf(c.ry), share: c.of ? c.rx.length / c.of : 0 }));
}

/**
 * Everything the study keeps of one pair of luma planes: the fitted similarity, how much of the frame agreed
 * with it, how well it explains the second frame, and the residual grid. `measured` is false, with every rate
 * null, when the frames hold too little texture: nothing is reported as zero that was not measured.
 */
export function analysePair(a, b, w, h, opts = {}) {
  const minConfidence = opts.minConfidence ?? FLOW.minConfidence;
  const flow = denseFlow(a, b, w, h, { minConfidence });
  const fit = fitSimilarity(flow, opts);
  if (!fit) return { measured: false, tx: null, ty: null, rot: null, logScale: null, ...matchAfter(a, b, w, h, null, opts) };
  const q = matchAfter(a, b, w, h, fit, opts);
  const tracked = q.match === null || q.match >= (opts.matchTracked ?? STUDY.matchTracked);
  const reach = Math.hypot(fit.tx, fit.ty) + Math.abs(fit.logScale) * Math.max(w, h) / 2;
  return { measured: true, ...fit, ...q, tracked, fast: !tracked || reach > (opts.fastPixels ?? STUDY.fastPixels), grid: residualGrid(flow, fit, minConfidence, opts.margin ?? STUDY.margin) };
}

// ---- curves ----------------------------------------------------------------------------------

/**
 * Per-pair rates into the camera's curves, one value per analysed frame (the first is 0): pan and tilt in
 * widths of the frame at the segment's start, roll in degrees, logZoom the natural log of the zoom ratio.
 * The picture's shift is divided by the zoom so far and turned back by the roll so far, which makes pan and
 * tilt the travel of the view's centre and not of the pixels. A pair that was not measured, or that the flow
 * did not follow (`tracked` false), takes the rates of its followed neighbours (interpolated), since a fit to
 * flow that lost the picture is noise; returns null when no pair was followed.
 */
export function integrate(pairs, width) {
  const usable = (p) => p.measured && p.tracked !== false;
  const keys = ["tx", "ty", "rot", "logScale"], ok = pairs.map((p, i) => (usable(p) ? i : -1)).filter((i) => i >= 0);
  if (!ok.length) return null;
  const rate = (i, key) => {
    if (usable(pairs[i])) return pairs[i][key];
    const before = ok.filter((k) => k < i).at(-1), after = ok.find((k) => k > i);
    if (before === undefined) return pairs[after][key];
    if (after === undefined) return pairs[before][key];
    return pairs[before][key] + ((pairs[after][key] - pairs[before][key]) * (i - before)) / (after - before);
  };
  const pan = [0], tilt = [0], roll = [0], logZoom = [0];
  for (let i = 0; i < pairs.length; i++) {
    const [tx, ty, rot, ls] = keys.map((k) => rate(i, k));
    const z = logZoom[i] + ls, r = roll[i] + rot, c = Math.cos(r / R2D), s = Math.sin(r / R2D), zoom = Math.exp(z);
    // the view centre's step in the start frame's axes: -R(-roll) t / zoom
    const dx = -(c * tx + s * ty) / zoom, dy = -(-s * tx + c * ty) / zoom;
    pan.push(pan[i] + dx / width); tilt.push(tilt[i] - dy / width); roll.push(r); logZoom.push(z);
  }
  return { pan, tilt, roll, logZoom };
}

const cubic = (s, p, q) => 3 * (1 - s) * (1 - s) * s * p + 3 * (1 - s) * s * s * q + s * s * s;

function paramAt(u, x1, x2) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const s = 0.5 * (lo + hi); if (cubic(s, x1, x2) < u) lo = s; else hi = s; }
  return 0.5 * (lo + hi);
}

/** The easing's value at each u: "linear", or control points [x1, y1, x2, y2]. */
export function easeValues(ease, us) {
  if (ease === "linear") return us.map((u) => clamp(u, 0, 1));
  return us.map((u) => bezierY(u, ...ease));
}

const errorOf = (ys, fit) => { let ss = 0, mx = 0; for (let i = 0; i < ys.length; i++) { const d = Math.abs(ys[i] - fit[i]); ss += d * d; if (d > mx) mx = d; } return { rmse: Math.sqrt(ss / ys.length), max: mx }; };

/**
 * The cubic bezier from (0, 0) to (1, 1) nearest a normalised curve (us and ys, both running 0 to 1). x1 and
 * x2 are searched within 0..1, first on a grid of tenths and then by coordinate descent; for each pair the
 * best y1 and y2 are a linear least-squares problem, solved exactly and kept within -1..2. The result is
 * snapped to "linear" when the curve is straight, and to a named easing when that easing fits the samples
 * about as well as the free fit or its control points lie within a tolerance of it.
 * Returns { ease (a name or { bezier }), bezier (control points, null for linear), rmse, max }.
 */
export function fitEasing(us, ys, opts = {}) {
  const o = { ...STUDY, ...opts };
  const score = (x1, x2) => {
    let aa = 0, ab = 0, bb = 0, ar = 0, br = 0;
    const S = us.map((u) => paramAt(u, x1, x2));
    for (let i = 0; i < S.length; i++) {
      const s = S[i], A = 3 * (1 - s) * (1 - s) * s, B = 3 * (1 - s) * s * s, r = ys[i] - s * s * s;
      aa += A * A; ab += A * B; bb += B * B; ar += A * r; br += B * r;
    }
    const det = aa * bb - ab * ab;
    let y1 = Math.abs(det) > 1e-12 ? (ar * bb - br * ab) / det : x1, y2 = Math.abs(det) > 1e-12 ? (br * aa - ar * ab) / det : x2;
    y1 = clamp(y1, -1, 2); y2 = clamp(y2, -1, 2);
    let ss = 0;
    for (let i = 0; i < S.length; i++) ss += (cubic(S[i], y1, y2) - ys[i]) ** 2;
    return { x1, y1, x2, y2, ss };
  };
  let best = null;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) { const c = score(i / 10, j / 10); if (!best || c.ss < best.ss) best = c; }
  for (let step = 0.05; step > 0.002; step /= 2) {
    for (let moved = true, guard = 0; moved && guard < 40; guard++) {
      moved = false;
      for (const [dx1, dx2] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const c = score(clamp(best.x1 + dx1, 0, 1), clamp(best.x2 + dx2, 0, 1));
        if (c.ss < best.ss - 1e-15) { best = c; moved = true; }
      }
    }
  }
  const free = [best.x1, best.y1, best.x2, best.y2].map((v) => round(v, 4));
  const freeErr = errorOf(ys, easeValues(free, us));
  const lin = errorOf(ys, easeValues("linear", us));
  if (lin.rmse <= o.straight || lin.rmse <= freeErr.rmse + o.snap / 3) return { ease: "linear", bezier: null, ...lin };
  let named = null;
  for (const [name, pts] of Object.entries(EASINGS)) {
    if (typeof pts === "string") continue;
    const err = errorOf(ys, easeValues(pts, us)), near = Math.max(...pts.map((p, i) => Math.abs(p - free[i])));
    if ((err.rmse <= freeErr.rmse + o.snap || near <= o.snapPoints) && (!named || err.rmse < named.rmse)) named = { ease: name, bezier: [...pts], ...err };
  }
  return named ?? { ease: { bezier: free }, bezier: free, ...freeErr };
}

/**
 * A curve (values `vs` at times `ts`) as up to maxPieces eased pieces end to end. One bezier is fitted first;
 * while the worst sample is further from the fit than fitTolerance of the curve's range, the piece that holds
 * it is split there. A piece that ends where it began (under holdShare of the range) is a hold.
 * Returns null for a curve with no range, else { pieces: [{ i0, i1, t0, t1, v0, v1, ease, bezier, hold }],
 * fitted (the fit at every sample), rmse and maxError (as shares of the range), segments, range, explained }.
 */
export function fitCurve(ts, vs, opts = {}) {
  const o = { ...STUDY, ...opts };
  const n = vs.length, range = Math.max(...vs) - Math.min(...vs);
  if (n < 3 || !(range > 1e-12)) return null;
  const fitPiece = (i0, i1) => {
    const d = vs[i1] - vs[i0], span = ts[i1] - ts[i0], us = [];
    for (let i = i0; i <= i1; i++) us.push((ts[i] - ts[i0]) / span);
    const hold = Math.abs(d) < o.holdShare * range;
    const f = hold || i1 - i0 < 2 ? { ease: "linear", bezier: null } : fitEasing(us, us.map((_, k) => (vs[i0 + k] - vs[i0]) / d), o);
    const shape = easeValues(f.bezier ?? "linear", us);
    return { i0, i1, t0: ts[i0], t1: ts[i1], v0: vs[i0], v1: vs[i1], ease: f.ease, bezier: f.bezier, hold, values: shape.map((y) => vs[i0] + d * y) };
  };
  const worst = (p) => { let at = p.i0, mx = 0; p.values.forEach((y, k) => { const e = Math.abs(y - vs[p.i0 + k]); if (e > mx) { mx = e; at = p.i0 + k; } }); return { at, err: mx / range }; };
  let pieces = [fitPiece(0, n - 1)];
  while (pieces.length < o.maxPieces) {
    let pick = null;
    for (const p of pieces) {
      const w = worst(p);
      if (w.err > o.fitTolerance && p.i1 - p.i0 >= 2 * o.minPiece - 1 && (!pick || w.err > pick.err)) pick = { ...w, p };
    }
    if (!pick) break;
    const at = clamp(pick.at, pick.p.i0 + o.minPiece - 1, pick.p.i1 - o.minPiece + 1);
    pieces = pieces.flatMap((p) => (p === pick.p ? [fitPiece(p.i0, at), fitPiece(at, p.i1)] : [p]));
  }
  if (pieces.length === 1 && !pieces[0].hold && pieces[0].i1 - pieces[0].i0 >= 3) {
    // one piece: its ends are fitted too, so a shaken first or last frame does not tilt the whole curve
    const us = ts.map((t) => (t - ts[0]) / (ts[n - 1] - ts[0]));
    let p = pieces[0];
    for (let pass = 0; pass < 2; pass++) {
      const shape = easeValues(p.bezier ?? "linear", us), ms = mean(shape), mv = mean(vs);
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (shape[i] - ms) * (vs[i] - mv); sxx += (shape[i] - ms) ** 2; }
      const beta = sxx > 0 ? sxy / sxx : 0, alpha = mv - beta * ms;
      if (!(Math.abs(beta) > 1e-12)) break;
      const f = pass === 0 ? fitEasing(us, vs.map((v) => (v - alpha) / beta), o) : { ease: p.ease, bezier: p.bezier };
      p = { ...p, v0: alpha, v1: alpha + beta, ease: f.ease, bezier: f.bezier, values: easeValues(f.bezier ?? "linear", us).map((y) => alpha + beta * y) };
    }
    pieces = [p];
  }
  const fitted = new Array(n);
  for (const p of pieces) p.values.forEach((y, k) => { fitted[p.i0 + k] = y; });
  const err = errorOf(vs, fitted), m = mean(vs);
  let tot = 0, res = 0;
  for (let i = 0; i < n; i++) { tot += (vs[i] - m) ** 2; res += (vs[i] - fitted[i]) ** 2; }
  return { pieces: pieces.map(({ values, ...p }) => p), fitted, rmse: err.rmse / range, maxError: err.max / range, segments: pieces.length, range,
    explained: tot > 0 ? 1 - res / tot : 0 };
}

/** The strongest frequency of a series sampled every dt seconds (mean removed, Hann window), and how often it crosses zero a second. */
export function dominantFrequency(values, dt) {
  const n = values.length, m = mean(values);
  if (n < 6 || !(dt > 0)) return { frequency: null, crossings: 0 };
  const x = values.map((v, i) => (v - m) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))));
  let best = 0, at = null;
  for (let k = 1; k <= Math.floor(n / 2); k++) {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { re += x[i] * Math.cos((2 * Math.PI * k * i) / n); im -= x[i] * Math.sin((2 * Math.PI * k * i) / n); }
    const p = re * re + im * im;
    if (p > best) { best = p; at = k; }
  }
  let cross = 0;
  for (let i = 1; i < n; i++) if ((values[i] - m) * (values[i - 1] - m) < 0) cross++;
  return { frequency: at === null ? null : at / (n * dt), crossings: cross / ((n - 1) * dt) };
}

// ---- parallax --------------------------------------------------------------------------------

/**
 * Whether parts of the frame move at their own rate in the way depth makes them. Per grid cell, over the
 * pairs, the residual is regressed on the camera's own motion: on the fitted shift (a nearer layer slides
 * further under a truck or pedestal) and, for the eight outer cells, on the fitted growth times the cell's
 * offset from the centre (a nearer layer grows faster under a dolly). A cell's `rate` is that slope: 0.5 says
 * it moves half again as fast as the ground the fit chose. `amount` is the largest rate among cells whose
 * residual the regression explains; `found` when it passes parallaxMin. `tested` is false when the camera
 * did not move that way, so there was nothing to tell apart.
 */
export function parallax(pairs, width, height, opts = {}) {
  const o = { ...STUDY, ...opts };
  const used = pairs.filter((p) => p.measured && p.tracked !== false && p.grid);
  const centre = (c) => [((c % 3) - 1) * (width / 3), (Math.floor(c / 3) - 1) * (height / 3)];
  const one = (drive, strength, minDrive) => {
    const cells = Array.from({ length: 9 }, () => ({ sxy: 0, sdd: 0, srr: 0, n: 0 }));
    for (const p of used) {
      for (let c = 0; c < 9; c++) {
        const d = drive(p, c);
        if (!d || p.grid[c].share < 0.2) continue;
        const g = p.grid[c], k = cells[c];
        k.sxy += g.rx * d[0] + g.ry * d[1]; k.sdd += d[0] * d[0] + d[1] * d[1]; k.srr += g.rx * g.rx + g.ry * g.ry; k.n++;
      }
    }
    const rates = cells.map((k) => (k.n >= 2 && k.sdd > 1e-9 ? k.sxy / k.sdd : null));
    const tested = used.length >= 2 && rms(used.map(strength)) >= minDrive;
    let amount = 0, coherence = null;
    cells.forEach((k, c) => {
      if (rates[c] === null || k.srr <= 0) return;
      const explained = (rates[c] * rates[c] * k.sdd) / k.srr;
      if (explained >= o.parallaxExplained && Math.sqrt(k.srr / k.n) >= o.parallaxPixels && Math.abs(rates[c]) > amount) { amount = Math.abs(rates[c]); coherence = explained; }
    });
    return { tested, found: tested && amount >= o.parallaxMin, amount: tested ? round(amount, 3) : null, coherence: tested ? round(coherence, 3) : null,
      grid: tested ? rates.map((r) => round(r, 3)) : null };
  };
  return {
    lateral: one((p) => [p.tx, p.ty], (p) => Math.hypot(p.tx, p.ty), 0.2),
    radial: one((p, c) => { const [x, y] = centre(c); return c === 4 ? null : [p.logScale * x, p.logScale * y]; }, (p) => (p.logScale * width) / 3, 0.1),
  };
}

// ---- one segment -----------------------------------------------------------------------------

const DEFAULT_HFOV = 2 * Math.atan(DEFAULT_SENSOR[0] / (2 * STUDY.nominalFocal)) * R2D;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "clip";

/** The RMS of the format's handheld noise per degree of its `amplitude`, read off a resolved probe, so a measured shake becomes that parameter. */
function handheldGain(frequency) {
  const probe = { schema: 1, kind: "recipe", id: "probe", title: "p", expresses: "p", pairs: "p", misuse: "p",
    params: { duration: { default: 30, min: 1, max: 60, unit: "s", doc: "length" } }, layers: [{ form: "handheld", seed: 1, amplitude: 1, frequency, octaves: 2 }] };
  const v = resolveRecipe(probe).channels.yaw.samples.v, m = mean(v);
  return Math.max(1e-6, rms(v.map((x) => x - m)));
}

/**
 * A segment's pairs into what the camera did. `pairs` are analysePair results between consecutive analysed
 * frames, `times` the seconds of those frames from the segment's start (one more than the pairs).
 * Returns { status: "measured" | "not-measured", reason, curves, series, fits, recovered, parallax, kind, kinds,
 * cannot, assumed, fit, pairs (counts), layers, duration }; `layers` are the recipe's layers and
 * buildRecipe wraps them. A not-measured segment has every recovered value null and no layers.
 */
export function studySegment(pairs, times, { width, height, hfov = null, subjectDistance = null, opts = {} } = {}) {
  const o = { ...STUDY, ...opts };
  const counts = { count: pairs.length, measured: pairs.filter((p) => p.measured).length, untracked: pairs.filter((p) => p.measured && p.tracked === false).length,
    fast: pairs.filter((p) => p.measured && p.fast).length };
  const assumed = { hfov, subjectDistance };
  const curves = integrate(pairs, width);
  if (!curves || counts.measured < Math.max(1, Math.ceil(pairs.length / 2))) {
    const reason = pairs.length ? "too little texture to follow: most of the frame is flat colour or straight edges" : "fewer than two frames";
    return { status: "not-measured", reason, curves: null, recovered: { pan: null, tilt: null, roll: null, zoom: null, shake: null }, parallax: null, kind: "not-measured", kinds: [],
      cannot: [`anything about this segment's camera: ${reason}`], assumed, fit: null, pairs: counts, layers: null, duration: times.at(-1) ?? 0 };
  }
  const good = pairs.filter((p) => p.measured && p.tracked !== false);
  counts.inliers = round(mean(good.map((p) => p.inliers)), 3);
  counts.match = round(mean(good.filter((p) => p.match !== null).map((p) => p.match)), 3);
  const duration = times.at(-1), dt = duration / (times.length - 1);
  const zoomCurve = curves.logZoom.map((z) => Math.exp(z));
  const par = parallax(pairs, width, height, o);
  const dolly = par.radial.found;

  // each curve in the quantity its layer animates: degrees or widths for a turn, focal ratio for a zoom, travel for a dolly
  const series = { pan: curves.pan, tilt: curves.tilt, roll: curves.roll, zoom: dolly ? zoomCurve.map((z) => 1 - 1 / z) : zoomCurve.map((z) => z - 1) };
  const floor = { pan: o.panMin, tilt: o.panMin, roll: o.rollMin, zoom: o.zoomMin };
  const fits = {}, residual = {}, moved = {};
  for (const [name, vs] of Object.entries(series)) {
    const f = fitCurve(times, vs, o);
    const m = mean(vs), flat = vs.map((v) => v - m);
    const resid = f ? vs.map((v, i) => v - f.fitted[i]) : flat;
    moved[name] = Boolean(f) && f.range >= floor[name] && f.explained >= o.explained && f.range > 3 * rms(resid);
    fits[name] = moved[name] ? f : null;
    residual[name] = moved[name] ? resid : flat;
  }

  // shake: what is left after the smooth fit, when it is large enough and crosses zero often enough to be broadband
  const freq = ["pan", "tilt"].map((k) => dominantFrequency(residual[k], dt));
  const shakeRms = { pan: rms(residual.pan), tilt: rms(residual.tilt), roll: rms(residual.roll) };
  const amplitude = Math.hypot(shakeRms.pan, shakeRms.tilt) / Math.SQRT2;
  const strongest = shakeRms.pan >= shakeRms.tilt ? freq[0] : freq[1];
  const moveRange = Math.max(fits.pan?.range ?? 0, fits.tilt?.range ?? 0);
  const shaking = amplitude >= Math.max(o.shakeMin, o.shakeOfMove * moveRange) && strongest.crossings >= o.shakeCrossings;

  const toDegrees = (fw, fov) => fw * 2 * Math.tan(fov / 2 / R2D) * R2D;
  const base = clamp(counts.inliers * clamp(counts.match ?? 1, 0, 1) * (good.length / counts.count), 0, 1);
  const whipped = counts.fast > 0;
  const rates = pairs.map((p, i) => Math.hypot(curves.pan[i + 1] - curves.pan[i], curves.tilt[i + 1] - curves.tilt[i]) / (times[i + 1] - times[i]));
  const whip = whipped || Math.max(...rates) >= o.whipRate;
  const confidence = (name) => round(base * (whipped ? 0.5 : 1) * (moved[name] ? 1 : 0.8), 2);
  const lateral = moved.pan || moved.tilt;
  // a move's extent is its fitted curve's, so a shaken last frame does not change how far the camera went
  const extentOf = (name) => (fits[name] ? fits[name].fitted.at(-1) - fits[name].fitted[0] : curves[name].at(-1));
  const turn = (name, travel, rotate) => {
    const fw = extentOf(name);
    const kind = !moved[name] ? "none" : par.lateral.found ? travel : rotate;
    return { extent: round(hfov ? toDegrees(fw, hfov) : fw), unit: hfov ? "degrees" : "frame-widths", frameWidths: round(fw), range: round(Math.max(...curves[name]) - Math.min(...curves[name])),
      moved: moved[name], kind, parallax: moved[name] ? par.lateral.amount : null, ambiguous: moved[name] && !par.lateral.found, underestimated: moved[name] && whipped, confidence: confidence(name) };
  };
  const ratio = zoomCurve.at(-1);
  // a zoom is only told from a dolly when something in the frame shows depth: parallax as the picture grows says
  // dolly; parallax under a sideways move with none as it grows says the lens did it
  const zoomKind = !moved.zoom ? "none" : dolly ? "dolly" : par.lateral.found && par.radial.tested ? "zoom" : "zoom-or-dolly";
  const recovered = {
    pan: turn("pan", "truck", "pan"),
    tilt: turn("tilt", "pedestal", "tilt"),
    roll: { extent: round(extentOf("roll"), 3), unit: "degrees", range: round(Math.max(...curves.roll) - Math.min(...curves.roll), 3), moved: moved.roll, confidence: confidence("roll") },
    zoom: { ratio: round(ratio), moved: moved.zoom, kind: zoomKind, parallax: moved.zoom ? par.radial.amount : null, ambiguous: zoomKind === "zoom-or-dolly", underestimated: moved.zoom && whipped, confidence: confidence("zoom") },
    shake: { present: shaking, amplitude: round(hfov ? toDegrees(amplitude, hfov) : amplitude, 6), unit: hfov ? "degrees" : "frame-widths", frameWidths: round(amplitude, 6),
      pan: round(shakeRms.pan, 6), tilt: round(shakeRms.tilt, 6), roll: round(shakeRms.roll, 4), frequency: shaking ? round(strongest.frequency, 2) : null,
      nyquist: round(0.5 / dt, 2), confidence: round(base * (shaking ? 1 : 0.8), 2) },
  };

  const kinds = [];
  if (moved.pan) kinds.push(recovered.pan.kind);
  if (moved.tilt) kinds.push(recovered.tilt.kind);
  if (moved.roll) kinds.push("roll");
  if (moved.zoom) kinds.push(zoomKind === "dolly" ? (ratio > 1 ? "push" : "pull") : zoomKind);
  if (whip) kinds.push("whip");
  if (shaking) kinds.push("handheld");
  if (!kinds.length) kinds.push("lock-off");

  // ---- the recipe's layers, and what each number leaned on -------------------------------------
  const fov = hfov ?? DEFAULT_HFOV, dist = subjectDistance ?? DEFAULT_START.distance, widthAt = 2 * Math.tan(fov / 2 / R2D);
  const focal = DEFAULT_SENSOR[0] / widthAt;
  const whole = (p) => p.i0 === 0 && p.i1 === times.length - 1;
  const spanOf = (p) => (whole(p) ? {} : { span: [round(p.t0, 4), round(p.t1, 4)] });
  const layers = [];
  const each = (name, make) => { for (const p of fits[name]?.pieces ?? []) if (!p.hold) layers.push({ ...make(p.v1 - p.v0), ease: p.ease, ...spanOf(p) }); };
  const axisMove = (axis, metres) => ({ form: "translate", axis, distance: round(Math.abs(metres), 4), direction: metres < 0 ? -1 : 1 });
  if (par.lateral.found) {
    each("pan", (d) => axisMove("right", d * widthAt * dist));
    each("tilt", (d) => axisMove("up", d * widthAt * dist));
  } else {
    each("pan", (d) => ({ form: "rotate", yaw: round(-d * widthAt * R2D, 4) }));
    each("tilt", (d) => ({ form: "rotate", pitch: round(d * widthAt * R2D, 4) }));
  }
  each("roll", (d) => ({ form: "rotate", roll: round(d, 4) }));
  let zoomPieces = 0;
  if (moved.zoom && dolly) each("zoom", (d) => axisMove("forward", d * dist));
  else if (moved.zoom) {
    // the format's zoom layer holds one eased span: the one piece that moves, else one curve over the whole move
    const moving = fits.zoom.pieces.filter((p) => !p.hold);
    zoomPieces = moving.length;
    const p = moving.length === 1 ? moving[0] : fitCurve(times, series.zoom, { ...o, maxPieces: 1 }).pieces[0];
    layers.push({ form: "zoom", from: round(focal, 3), to: round(focal * ratio, 3), ease: p.ease, ...spanOf(p) });
  }
  if (shaking) {
    const f = clamp(strongest.frequency ?? 1.2, 0.2, 12);
    layers.push({ form: "handheld", seed: 1, amplitude: round(toDegrees(amplitude, fov) / handheldGain(f), 4), frequency: round(f, 2), octaves: 2 });
  }
  if (!layers.length) layers.push({ form: "static" });

  const cannot = [];
  const says = (text) => { if (!cannot.includes(text)) cannot.push(text); };
  if (!hfov && (lateral || shaking)) says(`pan, tilt and shake in degrees: no field of view was given, so they are kept in frame-widths and the recipe's angles reproduce them on its own ${o.nominalFocal} mm lens (--hfov makes them the reference camera's)`);
  if (lateral && !par.lateral.found) says("pan versus truck, and tilt versus pedestal: nothing in the frame moved at its own rate, so a turn and a sideways move look the same; written as a turn");
  if (par.lateral.found) {
    says("how much of the sideways motion is a turn: with parallax in the frame the whole of it is written as travel");
    if (!hfov || !subjectDistance) says(`the travel in metres: it needs the field of view and the subject's distance, so the recipe's is for a ${round(fov, 1)} degree lens ${dist} m from its subject`);
  }
  if (moved.zoom && zoomKind === "zoom-or-dolly") says("zoom versus dolly: nothing in the frame grew at its own rate (a flat, distant or untextured scene), so a lens zoom and a camera moving in look the same; written as a zoom");
  if (moved.zoom && dolly && !subjectDistance) says(`the dolly's travel in metres: it needs the subject's distance, so the recipe's is for a subject ${dist} m away`);
  if (zoomPieces > 1) says(`the zoom's timing in full: it took ${zoomPieces} eased pieces and the format's zoom layer holds one, so the recipe carries the one-curve fit`);
  if (whipped) says(`the extent of the fastest stretch: ${counts.fast} of ${counts.count} frame pairs moved at or past what the flow can follow${counts.untracked ? `, ${counts.untracked} of them lost and filled in from the pairs beside them` : ""}, so every extent here is an underestimate (lower --every, or study a slower take)`);
  if (counts.measured < counts.count) says(`${counts.count - counts.measured} of ${counts.count} frame pairs: too little texture to follow, so their motion is filled in from their neighbours`);
  if (!shaking && recovered.shake.nyquist < 6) says(`shake faster than ${recovered.shake.nyquist} Hz: the frames analysed are too far apart to show it (lower --every)`);
  says(DOMINANT_SUBJECT);
  says(hfov ? "focal length in millimetres: the recipe's is the given field of view on a 36 mm sensor, not the reference lens" : "focal length and field of view: the picture's motion does not carry them");
  says("absolute distance to anything in the scene, and speed in metres a second: a picture's motion carries no scale");
  says("composition: where the subject sits and why is observed by a person or an agent looking at the contact sheet, never measured here");

  const fitted = Object.values(fits).filter(Boolean);
  const fit = { rmse: round(Math.max(0, ...fitted.map((f) => f.rmse))), maxError: round(Math.max(0, ...fitted.map((f) => f.maxError))), segments: Math.max(0, ...fitted.map((f) => f.segments)),
    curves: Object.fromEntries(Object.entries(fits).filter(([, f]) => f).map(([k, f]) => [k, { rmse: round(f.rmse), maxError: round(f.maxError), segments: f.segments,
      of: k === "zoom" ? (dolly ? "travel" : "focal") : k === "roll" ? "degrees" : "frame-widths",
      pieces: f.pieces.map((p) => ({ span: [round(p.t0, 4), round(p.t1, 4)], from: round(p.v0, 6), to: round(p.v1, 6), ease: p.hold ? "hold" : p.ease })) }])) };
  return { status: "measured", reason: null, curves, series, fits, recovered, parallax: par, kind: kinds.join("+"), kinds, cannot, assumed, fit, pairs: counts, layers, duration,
    lens: { focal: round(focal, 3), distance: dist } };
}

/**
 * A studied segment as a recipe the camera format resolves, with its `learned` block. `from` is
 * { file, sha256, frames: [a, b], fps }; only the base name of `file` is kept, never a path.
 * Returns null for a segment that was not measured. validateRecipe takes the recipe once `learned` is set
 * aside, which is how the library keeps it.
 */
export function buildRecipe(segment, { id, from, method = METHOD } = {}) {
  if (segment.status !== "measured") return null;
  const d = Math.max(0.05, round(segment.duration, 4));
  const spans = segment.layers.some((l) => l.span);
  const file = String(from.file ?? "").split(/[\\/]/).filter(Boolean).at(-1) ?? "";
  return {
    schema: 1, kind: "recipe", id: slug(id), title: `Learned: ${segment.kinds.join(", ")}`,
    expresses: "Not judged: the study measures how the camera moved, and a person says what the move is for.",
    pairs: "Not judged: composition is observed by looking at the reference's contact sheet, never measured.",
    misuse: "Reusing it at another field of view or subject distance without reading what the study could not recover.",
    params: { duration: { default: d, min: spans ? d : round(d / 4, 4), max: round(d * 4, 4), unit: "s", doc: spans ? "Length of the move; its timed pieces keep their own seconds, so it can only run longer." : "Length of the move; the reference ran this long." } },
    start: { distance: segment.lens.distance, azimuth: 0, elevation: 0, lookAt: "subject" },
    lens: { focal: segment.lens.focal, aperture: 4, focus: "subject" },
    layers: segment.layers,
    learned: { from: { file, sha256: from.sha256 ?? null, frames: from.frames, fps: from.fps ?? null }, method, recovered: segment.recovered, assumed: segment.assumed,
      cannot: segment.cannot, fit: segment.fit },
  };
}

export const METHOD = "pyramidal Lucas-Kanade flow on luma; per frame pair a four-parameter similarity about the frame centre, a least-median start then least squares reweighted by Tukey's biweight; "
  + "parallax from the residual on a 3 x 3 grid; rates integrated to pan, tilt, roll and log-zoom; one cubic bezier per curve, split up to four pieces";

// ---- a whole clip ----------------------------------------------------------------------------

/** Frames held in memory as a source for studyClip: [{ index, luma, img? }], all width x height. */
export function memorySource(frames, { width, height, fps = null }) {
  return { width, height, fps, total: frames.length,
    async* frames({ first = -Infinity, last = Infinity, every = 1, at = null } = {}) {
      const picked = at ? frames.filter((f) => at.includes(f.index)) : frames.filter((f) => f.index >= first && f.index <= last).filter((_, k) => k % Math.max(1, every) === 0);
      for (const f of picked) yield f;
    } };
}

/**
 * The cuts of a clip. `source` is { width, height, fps, frames(opts) }, where frames({ first, last, every, at })
 * is an async iterator of { index, luma } at width x height. One pass over every frame gathers the signature
 * distances; each candidate is then confirmed on its own pair of frames: a cut is kept when neither the fitted
 * motion nor any whole-picture shift explains the new frame, and the picture's structure changed with it (a
 * change of brightness alone, an exposure ramp or a lift on a still shot, is no cut). Returns { indices (every frame's
 * number, in order), cuts, fast, shots, rhythm }. A cut is { frame (the first frame of the new shot), t, kind:
 * "hard" | "soft", distance, match, confirmed }, a soft one with `from` and `to`, the frames the change runs
 * between. `shots` are the stretches between cuts as { n, first, last, frames, seconds }.
 */
export async function findCuts(source, opts = {}) {
  const o = { ...STUDY, ...opts }, { width: w, height: h, fps } = source, say = opts.progress ?? (() => {});
  const indices = [], d = [], lin = [null], change = [null];
  let a = null, b = null, sigB = null;
  for await (const f of source.frames({})) {
    const sig = lumaSignature(f.luma, w, h);
    if (b) {
      d.push(meanAbsDiff(sigB, sig));
      if (a) { const l = linearity(a, b, f.luma); lin.push(l.linearity); change.push(l.change); }
    }
    indices.push(f.index); a = b; b = f.luma; sigB = sig;
    if (indices.length % 200 === 0) say(`cuts: ${indices.length} frames read`);
  }
  lin.push(null); change.push(null);
  const cand = cutCandidates({ d, lin, change }, o);
  const need = new Set();
  for (const k of cand.hard) { need.add(indices[k]); need.add(indices[k + 1]); }
  const mids = cand.soft.map(([j0, j1]) => (j0 + j1) >> 1);
  for (const j of mids) { need.add(indices[j]); need.add(indices[j + 1]); }
  // the frame before and the frame after each soft change: what its structure is compared across
  for (const [j0, j1] of cand.soft) { need.add(indices[j0 - 1]); need.add(indices[j1 + 1]); }
  const held = new Map();
  if (need.size) for await (const f of source.frames({ at: [...need].sort((p, q) => p - q) })) held.set(f.index, f.luma);
  const t = (pos) => (fps ? round(pos / fps, 4) : null);
  const cuts = [];
  // Whether two frames are one picture at another brightness: their correlation, which ignores gain and lift, is
  // high as they stand, after the fitted motion, or after the best whole-picture shift. Null when either frame is
  // flat (a fade's black end), where there is no structure to compare and the change stands as a cut.
  const sameStructure = (a, b, p) => {
    const as = [matchAfter(a, b, w, h, null, o).match, p?.match ?? null, coarseShift(a, b, w, h).match].filter((m) => m !== null && m !== undefined);
    return as.length ? Math.max(...as) >= o.cutMatch : null;
  };
  for (const k of cand.hard) {
    const p = analysePair(held.get(indices[k]), held.get(indices[k + 1]), w, h, o);
    // a pair with nothing to follow is judged on the signature alone: two flat cards cut too
    let confirmed = p.match === null ? "signature" : p.match < o.cutMatch ? "motion" : null;
    if (confirmed === "motion" && coarseShift(held.get(indices[k]), held.get(indices[k + 1]), w, h).match >= o.cutMatch) {
      // the new frame is the old one a long way along: a whip the flow lost, not another shot
      cand.fast.push([k, k]);
      confirmed = null;
    }
    // the residual alone is not enough: a step in exposure leaves the flow nothing to hold, and the same picture
    if (confirmed === "motion" && matchAfter(held.get(indices[k]), held.get(indices[k + 1]), w, h, null, o).match >= o.cutMatch) confirmed = null;
    if (confirmed) cuts.push({ frame: indices[k + 1], position: k + 1, t: t(k + 1), kind: "hard", distance: round(d[k]), match: round(p.match, 3), confirmed });
  }
  cand.soft.forEach(([j0, j1], n) => {
    const p = analysePair(held.get(indices[mids[n]]), held.get(indices[mids[n] + 1]), w, h, o);
    if (p.gain !== null && p.gain >= o.softGain) return; // motion explains the change: a slow move, not a dissolve
    // a dissolve ends on another picture; a ramp in brightness ends on the same one, and is no cut
    const before = held.get(indices[j0 - 1]), after = held.get(indices[j1 + 1]);
    if (before && after && sameStructure(before, after, analysePair(before, after, w, h, o)) === true) return;
    const at = (j0 + j1 + 1) >> 1;
    cuts.push({ frame: indices[at], position: at, t: t(at), kind: "soft", from: indices[j0 - 1], to: indices[j1 + 1], fromPosition: j0 - 1, toPosition: j1 + 1,
      distance: round(mean(d.slice(j0 - 1, j1 + 1))), match: round(p.match, 3), confirmed: "motion" });
  });
  cuts.sort((p, q) => p.position - q.position);
  const shots = [];
  let start = 0;
  const push = (first, last) => { if (last >= first) shots.push({ n: shots.length + 1, first: indices[first], last: indices[last], firstPosition: first, lastPosition: last, frames: last - first + 1, seconds: fps ? round((last - first + 1) / fps, 4) : null }); };
  for (const c of cuts) {
    push(start, c.kind === "soft" ? c.fromPosition : c.position - 1);
    start = c.kind === "soft" ? c.toPosition : c.position;
  }
  push(start, indices.length - 1);
  // rhythm counts a shot from cut to cut, so the frames of a dissolve belong to the shots on either side of it
  const bounds = [0, ...cuts.map((c) => c.position), indices.length], lengths = [];
  for (let i = 1; i < bounds.length; i++) lengths.push((bounds[i] - bounds[i - 1]) / (fps || 1));
  const rhythm = { cuts: cuts.length, shots: lengths.length, unit: fps ? "seconds" : "frames", meanShot: round(mean(lengths), 4), medianShot: round(medianOf(lengths), 4),
    cutsPerMinute: fps && indices.length ? round(cuts.length / (indices.length / fps / 60), 3) : null };
  return { indices, cuts, fast: cand.fast.sort((p, q) => p[0] - q[0]).map(([k0, k1]) => ({ from: indices[k0], to: indices[k1 + 1] })), shots, rhythm };
}

/**
 * Study a clip: its cuts, then each shot between them on its own. Options: every (analyse every Nth frame),
 * segment (study only shot n, from 1), hfov, subjectDistance, name (the recipe id, numbered when there are
 * several), from ({ file, sha256 }), progress (a function given one line at a time).
 * Returns { cuts, fast, rhythm, segments }, each segment { n, frames, seconds, status, kind, curves, recovered,
 * ..., recipe (null when not measured), shown (three analysed frames with their fitted motion, for a sheet) }.
 */
export async function studyClip(source, opts = {}) {
  const { every = 2, segment = null, hfov = null, subjectDistance = null, name = "clip", from = {}, progress: say = () => {} } = opts;
  const { width: w, height: h } = source, fps = source.fps ?? null;
  const found = await findCuts(source, opts);
  const segments = [];
  for (const shot of found.shots) {
    if (segment !== null && shot.n !== segment) continue;
    const head = { n: shot.n, frames: [shot.first, shot.last], seconds: fps ? [round(shot.firstPosition / fps, 4), round(shot.lastPosition / fps, 4)] : null };
    const pairs = [], times = [], shown = [], count = Math.ceil(shot.frames / Math.max(1, every));
    const want = new Set([0, Math.max(0, (count - 2) >> 1), Math.max(0, count - 2)]);
    let prev = null, k = 0;
    const take = (f, position) => {
      times.push(position / (fps ?? STUDY.assumedFps));
      if (prev) {
        const p = analysePair(prev.luma, f.luma, w, h, opts);
        if (want.has(k - 1) && prev.img) shown.push({ index: prev.index, img: prev.img, model: p.measured ? { a: p.a, b: p.b, tx: p.tx, ty: p.ty } : null });
        pairs.push(p);
        if (pairs.length % 10 === 0) say(`shot ${shot.n}: ${pairs.length} of ${count - 1} frame pairs`);
      }
      prev = f; k++;
    };
    for await (const f of source.frames({ first: shot.first, last: shot.last, every })) take(f, (k * every));
    // the step rarely lands on the shot's last frame: it is read as one shorter step, so the move is studied to its end
    const covered = (k - 1) * every;
    if (k > 0 && covered < shot.frames - 1) for await (const f of source.frames({ at: [shot.last] })) take(f, shot.frames - 1);
    if (pairs.length < 2) {
      segments.push({ ...head, status: "too-short", reason: `${shot.frames} frames, ${pairs.length + 1} analysed: a move needs at least three`, kind: "too-short", kinds: [], recipe: null, shown,
        recovered: { pan: null, tilt: null, roll: null, zoom: null, shake: null }, cannot: ["anything about this segment's camera: it is too short to study"] });
      continue;
    }
    const s = studySegment(pairs, times, { width: w, height: h, hfov, subjectDistance, opts });
    if (s.status === "measured" && !fps) s.cannot.unshift(`timing in seconds: the clip carries no frame rate (a folder of frames without --rate), so ${STUDY.assumedFps} fps is assumed`);
    const id = found.shots.length > 1 && segment === null ? `${slug(name)}-${shot.n}` : slug(name);
    const recipe = buildRecipe(s, { id, from: { file: from.file, sha256: from.sha256, frames: [shot.first, shot.last], fps } });
    segments.push({ ...head, ...s, times, recipe, shown });
  }
  return { cuts: found.cuts, fast: found.fast, rhythm: found.rhythm, shots: found.shots, segments };
}
