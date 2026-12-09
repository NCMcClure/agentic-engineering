// Computed screens for the first-use suites (saliency, attention, journey,
// first-use): flat rectangles on a flat page, the way a UI is drawn. No binary
// fixture is committed; every picture is made here, the same way each time.
// Colours are 8-bit sRGB and boxes are [x0, y0, x1, y1] in 0..1, the shape a
// shot.json region has.
import fs from "node:fs";
import path from "node:path";
import { encodePng } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/png.mjs";
import { mulberry32 } from "./design-fixtures.mjs";

export const PAGE = [244, 244, 242]; // a light page
export const INK = [40, 44, 52]; // dark text or a dark block
export const GREY = [150, 152, 156]; // a quiet control
export const LOUD = [232, 84, 28]; // a saturated call to action
export const FAINT = [228, 229, 228]; // a control that barely differs from the page

/** A box in 0..1 as whole pixels: [x0, y0, x1, y1], end exclusive, at least one pixel each way. */
export function pixels([x0, y0, x1, y1], width, height) {
  const px0 = Math.round(x0 * width), py0 = Math.round(y0 * height);
  return [px0, py0, Math.max(px0 + 1, Math.round(x1 * width)), Math.max(py0 + 1, Math.round(y1 * height))];
}

/** A screen: a flat background with flat rectangles on it, later items over earlier ones. */
export function screen(width = 640, height = 400, { bg = PAGE, items = [] } = {}) {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) { data[i * 3] = bg[0]; data[i * 3 + 1] = bg[1]; data[i * 3 + 2] = bg[2]; }
  for (const { box, rgb } of items) {
    const [x0, y0, x1, y1] = pixels(box, width, height);
    for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) {
      const i = (y * width + x) * 3;
      data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2];
    }
  }
  return { width, height, channels: 3, data };
}

/** The boxes of a cols x rows grid of equal tiles inside `area`, in reading order; `fill` is the share of a cell a tile takes. */
export function grid(cols, rows, { area = [0.08, 0.12, 0.92, 0.88], fill = 0.5 } = {}) {
  const [ax0, ay0, ax1, ay1] = area;
  const cw = (ax1 - ax0) / cols, ch = (ay1 - ay0) / rows;
  const boxes = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cx = ax0 + cw * (c + 0.5), cy = ay0 + ch * (r + 0.5);
    boxes.push([cx - (cw * fill) / 2, cy - (ch * fill) / 2, cx + (cw * fill) / 2, cy + (ch * fill) / 2]);
  }
  return boxes;
}

export const CTA = [0.4, 0.42, 0.6, 0.56]; // where the lone call to action sits

/** One saturated button alone on the page: the screen a first-time visitor cannot misread. */
export const lone = (width, height) => screen(width, height, { items: [{ box: CTA, rgb: LOUD }] });

/** Twelve equal tiles: nothing says which one to use. `odd` paints one tile (by index) loud and the rest quiet. */
export function tiles(width, height, { odd = null, rgb = LOUD } = {}) {
  const boxes = grid(4, 3);
  return { img: screen(width, height, { items: boxes.map((box, i) => ({ box, rgb: odd === null ? rgb : i === odd ? LOUD : GREY })) }), boxes };
}

/** A faint target beside a large saturated block: the thing to use is out-shouted. */
export function shouted(width, height) {
  const target = [0.12, 0.44, 0.28, 0.54], block = [0.55, 0.2, 0.92, 0.8];
  return { img: screen(width, height, { items: [{ box: block, rgb: LOUD }, { box: target, rgb: FAINT }] }), target, block };
}

/** The picture with seeded noise of up to +-amp levels on every channel: a busy screen. */
export function speckled(img, amp, seed = 7) {
  const rand = mulberry32(seed);
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, img.data[i] + Math.round((rand() * 2 - 1) * amp)));
  return { ...img, data };
}

/** The picture flipped left to right. */
export function mirrored(img) {
  const { width, height, data } = img;
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = (y * width + (width - 1 - x)) * 3, to = (y * width + x) * 3;
    out[to] = data[from]; out[to + 1] = data[from + 1]; out[to + 2] = data[from + 2];
  }
  return { ...img, data: out };
}

/** The picture at k times the size, each pixel repeated: a retina capture of the same screen. */
export function upscaled(img, k = 2) {
  const { width, height, data } = img;
  const out = new Uint8Array(width * k * height * k * 3);
  for (let y = 0; y < height * k; y++) for (let x = 0; x < width * k; x++) {
    const from = (Math.floor(y / k) * width + Math.floor(x / k)) * 3, to = (y * width * k + x) * 3;
    out[to] = data[from]; out[to + 1] = data[from + 1]; out[to + 2] = data[from + 2];
  }
  return { width: width * k, height: height * k, channels: 3, data: out };
}

/** Write a picture as a PNG, creating its folders; returns the full path. */
export function savePng(dir, rel, img) {
  const full = path.join(dir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, encodePng(img));
  return full;
}
