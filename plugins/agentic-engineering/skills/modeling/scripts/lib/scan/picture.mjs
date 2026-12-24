// Pictures of a scan with a scale on them: a plot in millimetres (or in the
// scan's units, and then it says so) with a grid, numbered axes, a title and a
// key, drawn on RGB8 with the shared bitmap font. Light ground, so the grey of
// the scan, the blue of a part and the red of what is inside it stand apart.
import { CELL_H, drawText, textWidth, wrapText } from "../../../../../lib/font.mjs";
import { encodePng } from "../../../../../lib/png.mjs";

export const INK = [28, 30, 34], DIM = [96, 100, 108], GRID = [214, 217, 222], PAPER = [255, 255, 255], EMPTY = [240, 241, 243];
export const SCAN = [132, 136, 142], PART = [24, 78, 168], FILL = [221, 232, 250], INSIDE = [214, 24, 32], ALLOWED = [0, 140, 118];
/** Told apart from each other and from the scan's grey; a fitted circle takes the next one. */
export const MARKS = [[200, 40, 40], [24, 96, 190], [0, 130, 90], [170, 90, 0], [130, 50, 160], [0, 125, 150]];
const TEXT = 2, LINE = CELL_H * TEXT + 5;

/** Dark blue through green to yellow, even to the eye and readable without red and green (the viridis steps). */
const RAMP = [[68, 1, 84], [71, 44, 122], [59, 81, 139], [44, 113, 142], [33, 144, 141], [39, 173, 129], [92, 200, 99], [170, 220, 50], [253, 231, 37]];
export function ramp(f) {
  const x = Math.min(1, Math.max(0, f)) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x));
  return RAMP[i].map((c, k) => Math.round(c + (x - i) * (RAMP[i + 1][k] - c)));
}

/** A step of 1, 2 or 5 times a power of ten that puts at most `most` of them in `span`. */
export function stepFor(span, most) {
  const raw = span / most, power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((k) => k * power).find((s) => s >= raw * 0.999999);
}
/** A length to two decimals in mm; in scan units, which may be of any size, to four figures. */
export const shown = (v, mm, digits = 2) => (mm ? v.toFixed(digits).replace(/^-(0\.0+)$/, "$1") : String(Number(v.toPrecision(4)) + 0));
/** The multiples of a step between two values. */
export const ticks = (lo, hi, step) => { const out = []; for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + 1e-9 * step; i++) out.push(i * step); return out; };
/** A tick as short as its step allows. */
export const tickText = (v, step) => (Math.abs(v) < step / 1e6 ? "0" : v.toFixed(Math.max(0, -Math.floor(Math.log10(step) + 1e-9))));

export class Plot {
  /**
   * `window` [u0, v0, u1, v1] in mm, `size` the pixels of its longer side, `title` lines above it (wrapped), `axes`
   * the names across and up, `mirrored` when the first axis runs to the left, `right` pixels kept free beside it,
   * `notes` lines under it: a string, or { colour, text } for a swatch.
   */
  constructor({ window, size, title, axes, unit, mirrored = false, right = 16, notes = [] }) {
    const [u0, v0, u1, v1] = window;
    this.k = size / Math.max(u1 - u0, v1 - v0);
    Object.assign(this, { u0, v0, u1, v1, mirrored, w: Math.max(8, Math.round((u1 - u0) * this.k)), h: Math.max(8, Math.round((v1 - v0) * this.k)) });
    this.step = stepFor(Math.max(u1 - u0, v1 - v0), Math.max(4, Math.min(12, size / 75)));
    const upText = ticks(v0, v1, this.step).map((v) => tickText(v, this.step));
    this.left = 14 + Math.max(24, ...upText.map((s) => textWidth(s, TEXT)));
    const width = Math.max(this.left + this.w + right, 620), wrapped = title.flatMap((t, i) => wrapText(t, width - 20, TEXT).map((s) => [s, i ? DIM : INK]));
    const under = notes.flatMap((n) => wrapText(n.text ?? n, width - (n.colour ? 44 : 20), TEXT).map((s, i) => ({ text: s, colour: n.colour, swatch: Boolean(n.colour) && i === 0 })));
    this.top = 10 + wrapped.length * LINE + LINE + 4;
    const height = this.top + this.h + LINE * 2 + 12 + under.length * LINE + 6;
    this.img = { width, height, channels: 3, data: new Uint8Array(width * height * 3).fill(255) };
    wrapped.forEach(([s, c], i) => drawText(this.img, 10, 8 + i * LINE, s, c, TEXT));
    drawText(this.img, 10, this.top - LINE, `${axes[1]} up, ${unit}`, DIM, TEXT);
    const across = `${axes[0]} ${mirrored ? "to the left" : "to the right"}, ${unit}`;
    drawText(this.img, this.left, this.top + this.h + LINE + 4, across, DIM, TEXT);
    under.forEach((n, i) => { const y = this.top + this.h + 2 * LINE + 12 + i * LINE; if (n.swatch) this.rect(10, y, 18, 14, n.colour); drawText(this.img, n.colour ? 36 : 10, y, n.text, INK, TEXT); });
    this.rect(this.left, this.top, this.w, this.h, EMPTY);
  }
  X(u) { const x = (u - this.u0) * this.k; return this.left + (this.mirrored ? this.w - x : x); }
  Y(v) { return this.top + this.h - (v - this.v0) * this.k; }
  rect(x, y, w, h, c) { const { width, height, data } = this.img; for (let j = Math.max(0, y); j < Math.min(height, y + h); j++) for (let i = Math.max(0, x); i < Math.min(width, x + w); i++) data.set(c, 3 * (j * width + i)); }
  /** One pixel of the plot itself; anything outside it is left alone. `f` mixes the colour with what is there. */
  put(x, y, c, f = 1) {
    if (x < this.left || y < this.top || x >= this.left + this.w || y >= this.top + this.h) return;
    const { data, width } = this.img, i = 3 * (y * width + x);
    for (let k = 0; k < 3; k++) data[i + k] = f === 1 ? c[k] : Math.round(data[i + k] + f * (c[k] - data[i + k]));
  }
  dot(u, v, c, size = 2) { const x = Math.floor(this.X(u) - size / 2 + 0.5), y = Math.floor(this.Y(v) - size / 2 + 0.5); for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) this.put(x + i, y + j, c); }
  line(u0, v0, u1, v1, c, size = 1) { this.#stroke(this.X(u0), this.Y(v0), this.X(u1), this.Y(v1), c, size); }
  #stroke(x0, y0, x1, y1, c, size) {
    // Only the stretch inside the plot is walked, however far out an end lies.
    let a = 0, b = 1;
    for (const [p, d, lo, hi] of [[x0, x1 - x0, this.left - size, this.left + this.w + size], [y0, y1 - y0, this.top - size, this.top + this.h + size]]) {
      if (!d) { if (p < lo || p > hi) return; continue; }
      const s = (lo - p) / d, t = (hi - p) / d;
      a = Math.max(a, Math.min(s, t)); b = Math.min(b, Math.max(s, t));
    }
    if (!(a <= b)) return;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * (b - a))), off = (size - 1) / 2;
    for (let i = 0; i <= n; i++) { const f = a + (b - a) * i / n, x = Math.round(x0 + f * (x1 - x0) - off), y = Math.round(y0 + f * (y1 - y0) - off); for (let j = 0; j < size; j++) for (let k = 0; k < size; k++) this.put(x + k, y + j, c); }
  }
  circle(u, v, r, c, size = 2) { const n = Math.max(24, Math.min(720, Math.ceil(r * this.k))); for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n, b = 2 * Math.PI * (i + 1) / n; this.line(u + r * Math.cos(a), v + r * Math.sin(a), u + r * Math.cos(b), v + r * Math.sin(b), c, size); } }
  /** Text over the plot on a patch of paper, so it reads on any colour; kept inside. */
  label(u, v, text, c, dx = 6, dy = -20) {
    const w = textWidth(text, TEXT), x = Math.round(Math.min(this.left + this.w - w - 4, Math.max(this.left + 2, this.X(u) + dx))), y = Math.round(Math.min(this.top + this.h - 20, Math.max(this.top + 2, this.Y(v) + dy)));
    this.rect(x - 2, y - 2, w + 2, CELL_H * TEXT + 3, PAPER);
    drawText(this.img, x, y, text, c, TEXT);
  }
  /** The grid, its numbers and the frame. `over` lays the lines lightly on a filled plot, with zero a little stronger. */
  grid({ over = false } = {}) {
    const { step, img } = this, bottom = this.top + this.h;
    let free = -Infinity;
    for (const u of ticks(this.u0, this.u1, step).sort((a, b) => this.X(a) - this.X(b))) {
      const x = Math.min(this.left + this.w - 1, Math.round(this.X(u))), s = tickText(u, step), w = textWidth(s, TEXT), zero = s === "0", at = Math.max(2, Math.round(x - w / 2));
      for (let y = this.top; y < bottom; y++) this.put(x, y, over ? INK : GRID, over ? (zero ? 0.6 : 0.22) : 1);
      if (!over && zero) for (let y = this.top; y < bottom; y++) this.put(x, y, DIM, 0.5);
      if (at > free && at + w < img.width) { drawText(img, at, bottom + 6, s, INK, TEXT); free = at + w + 10; }
    }
    for (const v of ticks(this.v0, this.v1, step)) {
      const y = Math.min(bottom - 1, Math.round(this.Y(v))), s = tickText(v, step), zero = s === "0";
      for (let x = this.left; x < this.left + this.w; x++) this.put(x, y, over ? INK : GRID, over ? (zero ? 0.6 : 0.22) : 1);
      if (!over && zero) for (let x = this.left; x < this.left + this.w; x++) this.put(x, y, DIM, 0.5);
      drawText(img, this.left - 6 - textWidth(s, TEXT), Math.max(this.top, y - 7), s, INK, TEXT);
    }
  }
  border() { const l = this.left, t = this.top; this.rect(l - 1, t - 1, this.w + 2, 1, DIM); this.rect(l - 1, t + this.h, this.w + 2, 1, DIM); this.rect(l - 1, t, 1, this.h, DIM); this.rect(l + this.w, t, 1, this.h, DIM); }
  png() { this.border(); return encodePng(this.img); }
}

/** The box, across and up, that holds all but the outermost of the points, with a little room: a scan has strays far out. */
export function windowOf(P, [a, b] = [0, 1]) {
  const step = Math.max(1, Math.floor(P.length / 3 / 100000)), of = (k) => { const v = []; for (let i = k; i < P.length; i += 3 * step) v.push(P[i]); v.sort((x, y) => x - y); return [v[Math.floor(0.002 * (v.length - 1))], v[Math.ceil(0.998 * (v.length - 1))]]; };
  const [x0, x1] = of(a), [y0, y1] = of(b), room = 0.03 * Math.max(x1 - x0, y1 - y0) || 1;
  return [x0 - room, y0 - room, x1 + room, y1 + room];
}

/**
 * The scan from above, or from below, coloured by height: { png, range, shown }. From below a person sees X run to the
 * left when Y is up, and the lowest surface nearest. `range` is the heights the colours stretch over, else all but the
 * outermost 1 percent at each end.
 */
export function heightMap({ positions: P, triangles: T }, { window, size, range = null, below = false, title, unit }) {
  const key = 170, plot = new Plot({ window, size, title, axes: ["X", "Y"], unit, mirrored: below, right: key }), { w, h, left, top } = plot;
  const Z = new Float64Array(w * h).fill(NaN), nearer = below ? (a, b) => a < b : (a, b) => a > b;
  const set = (x, y, z) => { const i = y * w + x; if (Number.isNaN(Z[i]) || nearer(z, Z[i])) Z[i] = z; };
  const px = (i) => plot.X(P[3 * i]) - left - 0.5, py = (i) => plot.Y(P[3 * i + 1]) - top - 0.5;
  if (T) for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2], xa = px(a), ya = py(a), xb = px(b), yb = py(b), xc = px(c), yc = py(c);
    const x0 = Math.max(0, Math.ceil(Math.min(xa, xb, xc))), x1 = Math.min(w - 1, Math.floor(Math.max(xa, xb, xc))), y0 = Math.max(0, Math.ceil(Math.min(ya, yb, yc))), y1 = Math.min(h - 1, Math.floor(Math.max(ya, yb, yc)));
    if (x0 > x1 || y0 > y1) continue;
    const d = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya);
    if (!d) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const v = ((x - xa) * (yc - ya) - (xc - xa) * (y - ya)) / d, u = ((xb - xa) * (y - ya) - (x - xa) * (yb - ya)) / d;
      if (v >= -1e-9 && u >= -1e-9 && u + v <= 1 + 1e-9) set(x, y, P[3 * a + 2] + v * (P[3 * b + 2] - P[3 * a + 2]) + u * (P[3 * c + 2] - P[3 * a + 2]));
    }
  } else {
    // A cloud's points are drawn as wide as they lie apart, so its surface closes.
    const r = Math.min(6, Math.floor(Math.sqrt(w * h / (P.length / 3)) * 0.9));
    for (let i = 0; i < P.length / 3; i++) { const x = Math.round(px(i)), y = Math.round(py(i)); for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) if (x + k >= 0 && x + k < w && y + j >= 0 && y + j < h) set(x + k, y + j, P[3 * i + 2]); }
  }
  const seen = Z.filter((z) => !Number.isNaN(z)).sort();
  let [lo, hi] = range ?? (seen.length ? [seen[Math.floor(0.01 * (seen.length - 1))], seen[Math.ceil(0.99 * (seen.length - 1))]] : [0, 1]);
  if (!(hi > lo)) [lo, hi] = [lo - 0.5, lo + 0.5];
  const at = (x, y) => Z[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const z = Z[y * w + x];
    if (Number.isNaN(z)) continue;
    // A step in the surface is darkened, so an edge shows where two heights have nearly one colour.
    const slope = Math.hypot(at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1)) * plot.k / 2, shade = Number.isNaN(slope) ? 1 : 1 - 0.35 * Math.min(1, Math.max(0, slope - 0.25) / 1.5);
    plot.put(left + x, top + y, ramp((z - lo) / (hi - lo)).map((c) => Math.round(c * shade)));
  }
  plot.grid({ over: true });
  const kx = left + w + 24, kh = Math.min(h - 40, 420), ky = top + 28, step = stepFor(hi - lo, Math.max(2, Math.min(9, kh / 40)));
  drawText(plot.img, kx - 4, top - 2, "Z, height", DIM, TEXT);
  for (let y = 0; y < kh; y++) plot.rect(kx, ky + y, 22, 1, ramp(1 - y / (kh - 1)));
  for (const z of ticks(lo, hi, step)) { const y = Math.round(ky + (kh - 1) * (1 - (z - lo) / (hi - lo))); plot.rect(kx + 22, y, 6, 1, INK); drawText(plot.img, kx + 32, y - 7, tickText(z, step), INK, TEXT); }
  return { png: plot.png(), range: [lo, hi], shown: seen.length / (w * h), outside: seen.length ? seen.filter((z) => z < lo || z > hi).length / seen.length : 0 };
}

/** A cut at one height with the circles found in it, numbered as they are listed. */
export function sliceMap(cut, circles, { window, size, title, unit }) {
  const notes = [{ colour: INK, text: cut.ordered ? "the scan, cut at this height" : `the scan's points within ${cut.slab.toPrecision(2)} of this height` },
    ...circles.slice(0, 12).map((c, i) => ({ colour: MARKS[i % MARKS.length], text: `${i + 1}  dia ${shown(c.diameter, unit === "mm")} ${c.side === "unknown" ? "" : `${c.side} `}at ${shown(c.x, unit === "mm")}, ${shown(c.y, unit === "mm")}, ${Math.round(100 * c.covered)}% covered` }))];
  const plot = new Plot({ window, size, title, axes: ["X", "Y"], unit, notes: circles.length ? notes : [...notes, "no circle was found in it"] });
  plot.grid();
  circles.slice(0, 12).forEach((c, i) => plot.circle(c.x, c.y, c.diameter / 2, MARKS[i % MARKS.length], 3));
  if (cut.ordered) for (let i = 0; i < cut.segments.length; i += 4) plot.line(cut.segments[i], cut.segments[i + 1], cut.segments[i + 2], cut.segments[i + 3], INK, 1);
  else for (let i = 0; i < cut.X.length; i++) plot.dot(cut.X[i], cut.Y[i], INK, 1);
  circles.slice(0, 12).forEach((c, i) => {
    const m = MARKS[i % MARKS.length], arm = 5 / plot.k;
    if (c.x < plot.u0 || c.x > plot.u1 || c.y < plot.v0 || c.y > plot.v1) return;
    plot.line(c.x - arm, c.y, c.x + arm, c.y, m, 2);
    plot.line(c.x, c.y - arm, c.x, c.y + arm, m, 2);
    plot.label(c.x, c.y, String(i + 1), m);
  });
  return plot.png();
}

/**
 * A cut through a part with the scan round it: the part's outline and its inside lightly filled, the scan's points
 * near the cut in grey, and the ones inside the part in red. `outline` is what fit.mjs returns; `points`
 * [[u, v, kind]] with kind 0 outside, 1 inside, 2 inside an allowed box.
 */
export function fitMap({ outline, points, mark = null }, { window, size, title, axes, notes }) {
  const has = (k) => points.some((p) => p[2] === k), plot = new Plot({ window, size, title, axes, unit: "mm", notes: [
    { colour: PART, text: "the part, cut here" }, { colour: SCAN, text: "the scan, points near this cut" },
    ...(has(1) ? [{ colour: INSIDE, text: "the scan's points inside the part" }] : []), ...(has(2) ? [{ colour: ALLOWED, text: "inside the part, in a box given with --allow" }] : []), ...notes] });
  const rows = Array.from({ length: plot.h }, () => []);
  for (let i = 0; i < outline.length; i += 5) {
    const [x0, y0, x1, y1] = [plot.X(outline[i]), plot.Y(outline[i + 1]) - plot.top, plot.X(outline[i + 2]), plot.Y(outline[i + 3]) - plot.top];
    // Half open at the lower end, so a corner two lines share is crossed once.
    for (let y = Math.max(0, Math.ceil(Math.min(y0, y1) - 0.5)); y < Math.min(plot.h, Math.ceil(Math.max(y0, y1) - 0.5)); y++) rows[y].push([x0 + (y + 0.5 - y0) / (y1 - y0) * (x1 - x0), outline[i + 4] < 0 ? 1 : -1]);
  }
  rows.forEach((crossings, y) => {
    let depth = 0;
    crossings.sort((a, b) => a[0] - b[0]).forEach(([x, by], i) => { depth += by; if (depth > 0 && i + 1 < crossings.length) for (let k = Math.max(plot.left, Math.round(x)); k < Math.min(plot.left + plot.w, Math.round(crossings[i + 1][0])); k++) plot.put(k, plot.top + y, FILL); });
  });
  plot.grid();
  for (const [kind, colour, dot] of [[0, SCAN, 2], [2, ALLOWED, 3], [1, INSIDE, 3]]) for (const [u, v, k] of points) if (k === kind) plot.dot(u, v, colour, dot);
  for (let i = 0; i < outline.length; i += 5) plot.line(outline[i], outline[i + 1], outline[i + 2], outline[i + 3], PART, 2);
  if (mark) { plot.circle(mark.u, mark.v, 9 / plot.k, INK, 2); plot.label(mark.u, mark.v, mark.text, INK, 14, -26); }
  return plot.png();
}
