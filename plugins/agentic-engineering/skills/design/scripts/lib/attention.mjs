// What pulls the eye on one screen, as numbers: the saliency model's order of
// looks (lib/saliency.mjs), where each look lands among the screen's named
// regions, how much of the map a target and each region hold against their
// area, which look first reaches the target and what came before it, and how
// busy the screen is by its edges. One screen, no verdict: a journey's
// scorecard reads these and decides. The sheet draws the same numbers for an
// agent's eyes and a person's.
import { labPlanes, linearPlanes } from "./color.mjs";
import { CELL_H, drawText, textWidth } from "./font.mjs";
import { edgeMap } from "./metrics.mjs";
import { PlError } from "./args.mjs";
import { drawLine, strokeRect } from "./plot.mjs";
import { ACCENT, BG, canvas, DIM, FG, GAP, HUE, pad, scaled, stack } from "./raster.mjs";
import { attentionOrder, MODEL, resample, SALIENCY, saliencyMap, workingImage } from "./saliency.mjs";
import { bar, DE_MAX, heatColour, MAX_WIDTH } from "./sheets.mjs";

const NOTE_FLAT = "flat: nothing stands out (every feature map fell under the noise floor), so there are no looks and every share is 0";
const NOTE_NO_VIEWPORT = "no meta.viewport: the target's size in CSS px is unknown";

const round = (v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5))
  : Array.isArray(v) ? v.map(round) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);

/** Whether v is [x0, y0, x1, y1] in 0..1 with x0 < x1 and y0 < y1. */
export const isBox = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1) && v[0] < v[2] && v[1] < v[3];

/** A viewport as [w, h] from `[w, h]` or `{ width, height }`, else null. */
export function viewportOf(v) {
  if (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n > 0)) return [v[0], v[1]];
  if (v && typeof v === "object" && [v.width, v.height].every((n) => typeof n === "number" && n > 0)) return [v.width, v.height];
  return null;
}

/** A 0..1 box as whole map cells [x0, y0, x1, y1], end exclusive, rounded to the nearest cell edge, at least one cell each way, inside the map. */
export function boxCells([x0, y0, x1, y1], width, height) {
  const cx0 = Math.min(width - 1, Math.max(0, Math.round(x0 * width)));
  const cy0 = Math.min(height - 1, Math.max(0, Math.round(y0 * height)));
  return [cx0, cy0, Math.min(width, Math.max(cx0 + 1, Math.round(x1 * width))), Math.min(height, Math.max(cy0 + 1, Math.round(y1 * height)))];
}

const contains = ([x0, y0, x1, y1], [x, y], gx = 0, gy = 0) => x >= x0 - gx && x <= x1 + gx && y >= y0 - gy && y <= y1 + gy;

/** The share of the map's edge pixels: thin edges of L* / 100 at the model's working size, so a 2x capture reads as the 1x one. */
export function edgeDensity(img) {
  const { img: work } = workingImage(img);
  const [L] = labPlanes(linearPlanes(work));
  const light = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) light[i] = L[i] / SALIENCY.lightScale;
  const edges = edgeMap(light, work.width, work.height);
  let n = 0;
  for (let i = 0; i < edges.length; i++) n += edges[i];
  return n / edges.length;
}

/**
 * The attention numbers of one screen. `regions` is { name: box }, `target`
 * { name, box } (name null for a bare box) or null, `viewport` the CSS
 * viewport as [w, h] or { width, height }; `saliency` is the screen's
 * saliencyMap when the caller has it already. Boxes are 0..1 of the frame. A
 * look (peak) is in a box for `rank` when it lands inside the box grown on
 * each side by half the inhibition radius, the slack of a look that lands on
 * a control's edge; a look's `region` is the first box that holds it as drawn.
 */
export function measureAttention(img, { regions = {}, target = null, viewport = null, strongShare = 0.5, saliency = null } = {}) {
  for (const [name, box] of Object.entries(regions)) if (!isBox(box)) throw new PlError(`region '${name}' is not a box: write x0,y0,x1,y1 in 0..1 with x0 < x1 and y0 < y1`);
  if (target && !isBox(target.box)) throw new PlError(`the target's box ${JSON.stringify(target.box)} is not a box: write x0,y0,x1,y1 in 0..1 with x0 < x1 and y0 < y1`);
  const { map, width, height, flat } = saliency ?? saliencyMap(img);
  const notes = [];
  if (flat) notes.push(NOTE_FLAT);

  let total = 0, top = 0;
  for (let i = 0; i < map.length; i++) { total += map[i]; if (map[i] > top) top = map[i]; }
  const order = flat ? [] : attentionOrder(map, width, height);
  const first = order[0]?.value ?? 0;
  // the target counts as a region by its name, after the named regions unless it is one of them
  const named = Object.entries(regions);
  if (target?.name && !(target.name in regions)) named.push([target.name, target.box]);
  const peaks = order.map((p, i) => ({ n: i + 1, at: p.at, strength: first > 0 ? p.value / first : 0, region: named.find(([, box]) => contains(box, p.at))?.[0] ?? null }));

  const grow = (SALIENCY.inhibition * Math.min(width, height)) / 2;
  const gx = grow / width, gy = grow / height;
  const measure = (box) => {
    const [x0, y0, x1, y1] = boxCells(box, width, height);
    let inside = 0, best = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = map[y * width + x]; inside += v; if (v > best) best = v; }
    const areaShare = (box[2] - box[0]) * (box[3] - box[1]);
    const share = total > 0 ? inside / total : 0;
    const hit = peaks.find((p) => contains(box, p.at, gx, gy));
    return { areaShare, share, pull: share / areaShare, rank: hit ? hit.n : null, strength: top > 0 ? best / top : 0 };
  };

  let t = null;
  if (target) {
    const m = measure(target.box);
    t = { name: target.name ?? null, box: target.box, ...m, competitors: peaks.filter((p) => m.rank === null || p.n < m.rank) };
    const vp = viewportOf(viewport);
    if (vp) t.cssSize = [Math.round((target.box[2] - target.box[0]) * vp[0]), Math.round((target.box[3] - target.box[1]) * vp[1])];
    else notes.push(NOTE_NO_VIEWPORT);
  }

  return round({
    size: [img.width, img.height], map: [width, height], model: MODEL, flat,
    strong: peaks.filter((p) => p.strength >= strongShare).length,
    edgeDensity: edgeDensity(img),
    peaks, target: t,
    regions: Object.fromEntries(Object.entries(regions).map(([name, box]) => [name, measure(box)])),
    notes,
  });
}

/** The one line a screen is summed up in: `strong 3, edges 0.071, target rank 4 pull 0.75`. */
export function attentionLine(doc) {
  const parts = [doc.flat ? "flat (nothing stands out)" : `strong ${doc.strong}`, `edges ${doc.edgeDensity.toFixed(3)}`];
  if (!doc.target) parts.push("no target");
  else parts.push(`target rank ${doc.target.rank ?? "none"} pull ${doc.target.pull.toFixed(2)}`);
  return parts.join(", ");
}

// ---- the sheet ----------------------------------------------------------------------------------

const SCALE = 2;
const LINE_H = CELL_H * SCALE + 6;
const MARK_R = 13; // a look's marker: a disc wide enough for a two-digit number at text scale 2

function disc(img, cx, cy, r, colour) {
  for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(img.height - 1, Math.floor(cy + r)); y++) {
    for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(img.width - 1, Math.floor(cx + r)); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) img.data.set(colour, (y * img.width + x) * 3);
    }
  }
}

function ring(img, cx, cy, r, colour, inner) {
  for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(img.height - 1, Math.floor(cy + r)); y++) {
    for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(img.width - 1, Math.floor(cx + r)); x++) {
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d <= r * r && d >= inner * inner) img.data.set(colour, (y * img.width + x) * 3);
    }
  }
}

// A look: a ring on the point itself, so what is looked at stays visible, and beside it a dark badge
// with the look's number, ringed in ink (a weak look in the second ink), set up and to the right, or
// whichever diagonal keeps it inside the panel.
function lookMarker(img, cx, cy, n, strong) {
  const ink = strong ? FG : DIM, off = MARK_R + 8;
  ring(img, cx, cy, 9, BG, 4); ring(img, cx, cy, 8, ink, 5);
  const bx = cx + off + MARK_R + 2 < img.width ? cx + off : cx - off;
  const by = cy - off - MARK_R - 2 >= 0 ? cy - off : cy + off;
  disc(img, bx, by, MARK_R + 2, ink);
  disc(img, bx, by, MARK_R, BG);
  const text = String(n);
  drawText(img, Math.round(bx - textWidth(text, SCALE) / 2) + 1, Math.round(by - (CELL_H * SCALE) / 2) + 1, text, ink, SCALE);
}

// A reader: a ring for a hit, a cross for a miss, each with a dark keyline so it reads on any screen.
function readerMarker(img, cx, cy, hit) {
  if (hit) {
    disc(img, cx, cy, 10, BG); disc(img, cx, cy, 8, HUE.green); disc(img, cx, cy, 4, BG);
  } else {
    for (const [t, c] of [[7, BG], [3, HUE.pink]]) {
      drawLine(img, cx - 8, cy - 8, cx + 8, cy + 8, c, t); drawLine(img, cx - 8, cy + 8, cx + 8, cy - 8, c, t);
    }
  }
}

// The box's outline drawn just outside it, the colour between two dark keylines, so it reads on a
// target painted in the accent itself.
function outline(img, box, colour) {
  const [x0, y0, x1, y1] = box, out = 5;
  const px = (v, n) => Math.max(0, Math.min(n - 1, Math.round(v * n)));
  const r = [px(x0, img.width) - out, px(y0, img.height) - out, px(x1, img.width) + out - 1, px(y1, img.height) + out - 1];
  strokeRect(img, ...r, BG, 7);
  strokeRect(img, ...r, colour, 3);
}

// The screen dimmed to grey, with the map laid over it on the fixed ramp: the more salient, the more of the ramp's colour.
function heatPanel(screen, map, mw, mh) {
  const { width, height } = screen;
  const up = resample(map, mw, mh, width, height);
  const out = canvas(width, height);
  for (let i = 0; i < width * height; i++) {
    const g = ((screen.data[i * 3] + screen.data[i * 3 + 1] + screen.data[i * 3 + 2]) / 3) * 0.3 + 20;
    const v = Math.max(0, Math.min(1, up[i])), a = 0.25 + 0.75 * v;
    const c = heatColour(v * DE_MAX);
    for (let k = 0; k < 3; k++) out.data[i * 3 + k] = Math.round(g * (1 - a) + c[k] * a);
  }
  return out;
}

// The ramp from 0 to 1 of the map's peak, with ticks, under the heat panel.
function legend(width) {
  const ramp = canvas(width, 12);
  for (let x = 0; x < width; x++) {
    const c = heatColour((x / Math.max(1, width - 1)) * DE_MAX);
    for (let y = 0; y < 12; y++) ramp.data.set(c, (y * width + x) * 3);
  }
  const ticks = canvas(width, LINE_H);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    const text = String(v), mark = Math.round(v * (width - 1));
    for (let y = 0; y < 4; y++) ticks.data.set(FG, (y * width + mark) * 3);
    drawText(ticks, Math.max(0, Math.min(width - textWidth(text, SCALE), mark - textWidth(text, SCALE) / 2)), 5, text, DIM, SCALE);
  }
  return stack([ramp, ticks], false, { gap: 0 });
}

/**
 * The sheet of one screen's attention: the screen on the left, with the target
 * boxed in the accent and each reader's point (a ring for a hit, a cross for a
 * miss); the same screen greyed under the saliency map on the right, on a fixed
 * 0..1 scale, with the looks numbered in the order the model takes them (ringed
 * in ink when strong, in the second ink when weak) and the target boxed again.
 * `readers` is [{ point: [x, y] in 0..1, hit }]; `saliency` is the screen's
 * saliencyMap when the caller has it already. Fits `maxWidth`.
 */
export function attentionSheet(img, doc, { maxWidth = MAX_WIDTH, readers = [], title = "", strongShare = 0.5, saliency = null } = {}) {
  const panelW = Math.floor((maxWidth - 2 * GAP - GAP) / 2);
  // a small screen is enlarged by a whole number with square pixels, a large one shrunk to the panel
  const k = img.width * 2 <= panelW ? Math.floor(panelW / img.width) : Math.min(1, panelW / img.width);
  const left = scaled(img, k);
  const { map, width: mw, height: mh } = saliency ?? saliencyMap(img);
  const right = heatPanel(left, map, mw, mh);
  const at = ([x, y], p) => [Math.round(x * p.width), Math.round(y * p.height)];

  if (doc.target) { outline(left, doc.target.box, ACCENT); outline(right, doc.target.box, ACCENT); }
  for (const r of readers) readerMarker(left, ...at(r.point, left), Boolean(r.hit));
  // the last look first, so look 1 is drawn on top where two overlap
  for (const p of [...doc.peaks].reverse()) lookMarker(right, ...at(p.at, right), p.n, p.strength >= strongShare);

  const head = `${title ? `${title}: ` : ""}${attentionLine(doc)}`;
  const leftCap = readers.length ? `screen | target boxed | readers: ring hit, cross miss (${readers.filter((r) => r.hit).length}/${readers.length})` : "screen | target boxed";
  const rightCap = doc.flat ? "saliency: flat, nothing stands out" : `saliency | ${doc.peaks.length} looks in order, ${doc.strong} strong`;
  const panels = stack([
    stack([bar(left.width, leftCap, DIM), left], false, { gap: 0 }),
    stack([bar(right.width, rightCap, DIM), right, legend(right.width)], false, { gap: 0 }),
  ], true);
  return pad(stack([bar(panels.width, head), panels], false, { gap: GAP }));
}
