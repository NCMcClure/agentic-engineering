// A deck as a PowerPoint file, in two pure halves around the library.
//
// planPptx(deck, plan, look, assets) turns deck.json and its resolved look
// (deck-look.mjs) into a spec: the layout, one slide master per frame kind,
// and per slide an ordered list of ops (text, points, table, chart, image,
// notes), each with option objects of its own, every position in inches
// inside the slide. pptx/write.mjs applies the spec with pptxgenjs, which
// changes the option objects it is handed, so no two ops share one.
//
// Tables and charts are always native ops, never pictures. A figure block is
// the figure's still and a clip block its poster, both as images; bullets are
// bullet runs, never a typed bullet character. A figure held at a beat takes
// that beat's still when the caller found one, and the hero still with a note
// when it did not. A chart value below 0 stops the build, as it fails the
// deck's check: the web deck draws nothing under the axis, and the two
// targets do not get to disagree.
//
// dumpPptx(zip) reads a written file back (zip.mjs) as text per slide, and
// checkDump(deck, dump) holds that text to the deck: slide count and order,
// a native part for every table and chart block, notes for every `said`, no
// placeholder text. Neither looks at a slide: that is `deck render`.

/** The slide size of each aspect, in inches. */
export const SLIDE_SIZES = Object.freeze({ "16:9": Object.freeze([13.333, 7.5]), "4:3": Object.freeze([10, 7.5]) });
/** The stage the kit draws each aspect on, in pixels: type sizes are the kit's, carried over at the same share of the width. */
const STAGE_PX = Object.freeze({ "16:9": 1280, "4:3": 1024 });
/** The kit's type sizes, in stage pixels at scale 1 (deck.css). */
export const TYPE_PX = Object.freeze({ hero: 64, title: 40, statement: 56, body: 28, small: 20, code: 20, number: 168, chrome: 16 });
export const MASTERS = Object.freeze({ title: "PT_TITLE", section: "PT_SECTION", content: "PT_CONTENT", close: "PT_CLOSE" });
export const OPS = Object.freeze(["text", "points", "table", "chart", "image", "notes"]);
export const CHART_TYPES = Object.freeze(["bar", "line", "pie"]);
const VISUAL = new Set(["table", "chart", "image", "figure", "clip"]);
/** Placeholder text that should never reach a deck: whole words, any case, so "Mastodon" is not "todo". */
export const PLACEHOLDER = /\b(?:todo|tbd|tbc|fixme|lorem ipsum|lorem|ipsum|x{3,}|click to (?:add|edit)(?: [a-z]+)?|insert [a-z ]*here)\b/i;
/** Average glyph width as a share of the font size, and line height, for the line-count estimate. */
const GLYPH = 0.52, LEADING = 1.2;

export const FINDINGS = Object.freeze({
  FIGURE_STILL: "figure-still-missing",   // a figure block with no still to place
  FIGURE_BEAT: "figure-beat-still",       // a figure held at a beat or a point, shown as its hero still (a note)
  IMAGE_SIZE: "image-size-unknown",       // an image whose size could not be read, so it fills its cell (a note)
  CHART_NEGATIVE: "chart-negative",       // a chart value below 0, which neither target draws
  IMAGE: "image-missing",                 // an image, or a clip's poster, that is not there
  CHART_TYPE: "chart-type",               // a chart type this builder does not write
  PIE_SERIES: "pie-series",               // a pie chart given more than one series: only the first is drawn
  OVERFLOW: "overflow-estimate",          // a text box whose estimated lines pass its height (an estimate)
  COUNT: "slide-count",                   // the file's slide count is not the deck's
  ORDER: "slide-order",                   // a slide's title is not the deck's at that place
  TABLE: "table-native",                  // a table block without a native table in the file
  CHART: "chart-native",                  // a chart block without a native chart in the file
  NOTES: "notes-missing",                 // a slide with `said` whose notes are not in the file
  PLACEHOLDER: "placeholder-text",        // placeholder text in the file
});
/** Problems of the plan that stop the file being written: a slide would be missing what it shows. */
export const BLOCKING = Object.freeze([FINDINGS.FIGURE_STILL, FINDINGS.IMAGE, FINDINGS.CHART_TYPE, FINDINGS.CHART_NEGATIVE]);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => typeof v === "string" && v.trim() !== "";
const r3 = (n) => Math.round(n * 1000) / 1000;
/** A table's entry under a name read from the deck, its own keys only: "constructor" names no figure. */
const pick = (table, key) => (typeof key === "string" && Object.hasOwn(table, key) ? table[key] : undefined);
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The pass sentence of the builder's own checks. */
export const pptxPass = (n, tables, charts) => `ok: ${count(n, "slide")}, their text and notes, ${count(tables, "native table")}, ${count(charts, "native chart")}, no placeholder text. Nobody has looked at a slide: run \`deck render\`.`;

/** The master a treatment's slide is drawn on. */
export const masterOf = (treatment) => (treatment === "title" ? MASTERS.title : treatment === "section" ? MASTERS.section : treatment === "close" ? MASTERS.close : MASTERS.content);

/**
 * The lines a box of paragraphs takes, by a rough glyph width: an estimate,
 * never a measurement. `paras` is [{ text, pt }].
 */
export function estimateLines(paras, widthIn) {
  let lines = 0, height = 0;
  for (const { text: t, pt } of paras) {
    const perLine = Math.max(1, Math.floor((widthIn * 72) / (pt * GLYPH)));
    const n = String(t).split("\n").reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / perLine)), 0);
    lines += n;
    height += (n * pt * LEADING) / 72;
  }
  return { lines, heightIn: r3(height) };
}

/** An image of known size fitted whole inside a box, centred: { x, y, w, h }. */
export function containIn(box, width, height) {
  if (!(width > 0 && height > 0)) return { ...box };
  const scale = Math.min(box.w / width, box.h / height);
  const w = width * scale, h = height * scale;
  return { x: r3(box.x + (box.w - w) / 2), y: r3(box.y + (box.h - h) / 2), w: r3(w), h: r3(h) };
}

/**
 * The spec a .pptx is written from.
 * @param {object} deck the parsed deck.json
 * @param {object | null} plan the parsed narrative plan (its title names the file)
 * @param {ReturnType<import("./deck-look.mjs").resolveLook>} look the resolved look
 * @param {{ figures?: Record<string, { path: string, width?: number, height?: number }>, figureBeats?: Record<string, { path: string, width?: number, height?: number }>, images?: Record<string, { path: string, width?: number, height?: number }>, titles?: boolean }} [assets]
 *   `figures` by figure name: the still `pt still` wrote; `figureBeats` by
 *   `<figure>.<beat>`: a still of one beat, where there is one; `images` by the
 *   repo-relative path a block names (an image's src, a clip's poster), with
 *   its absolute path and pixel size. `titles: false` leaves every title off.
 */
export function planPptx(deck, plan, look, assets = {}) {
  const aspect = Object.hasOwn(SLIDE_SIZES, deck?.aspect) ? deck.aspect : "16:9";
  const [W, H] = SLIDE_SIZES[aspect];
  const k = W / STAGE_PX[aspect];
  const scale = look.scale ?? 1;
  const pt = (name) => Math.round(TYPE_PX[name] * k * 72 * (name === "chrome" ? 1 : scale) * 10) / 10;
  const c = look.colours, f = look.fonts;
  const titles = assets.titles !== false;
  const figures = isObject(assets.figures) ? assets.figures : {};
  const figureBeats = isObject(assets.figureBeats) ? assets.figureBeats : {};
  const images = isObject(assets.images) ? assets.images : {};
  const problems = [], estimates = [];
  const problem = (code, message, slide) => problems.push({ code, message: `slide '${slide}': ${message}`, slide });

  // ---- geometry ----
  const g = r3((aspect === "4:3" ? 64 : 72) * k);
  const gap = r3(32 * k);
  const bottom = 0.6;
  const titleBox = { x: g, y: 0.5, w: r3(W - 2 * g), h: 1.15 };
  const contentTop = r3(titleBox.y + titleBox.h + 0.2);
  const heroTop = r3(H * 0.3);
  const heroBox = { x: g, y: heroTop, w: r3(W - 2 * g), h: 1.9 };
  const below = (box) => ({ x: g, y: r3(box.y + box.h + 0.15), w: r3(W - 2 * g), h: r3(H - (box.y + box.h + 0.15) - bottom) });
  const regions = {
    [MASTERS.content]: { x: g, y: contentTop, w: r3(W - 2 * g), h: r3(H - contentTop - bottom) },
    [MASTERS.title]: below(heroBox),
    [MASTERS.section]: below(heroBox),
    [MASTERS.close]: below(heroBox),
  };

  // ---- masters: a fresh object everywhere, built by a function each time ----
  const placeholder = (box, size, extra = {}) => ({
    placeholder: {
      options: { name: "title", type: "title", x: box.x, y: box.y, w: box.w, h: box.h, fontFace: f.display, fontSize: size, color: c.ink, bold: true, valign: "top", align: "left", ...extra },
      text: "",
    },
  });
  const rect = (x, y, w, h, color) => ({ rect: { x: r3(x), y: r3(y), w: r3(w), h: r3(h), fill: { color } } });
  const titleObjects = () => {
    const objects = [];
    if (look.titleSlide === "band") objects.push(rect(0, 0, 0.28, H, c.accent));
    if (titles) objects.push(placeholder(heroBox, pt("hero"), look.titleSlide === "center" ? { align: "center", valign: "middle" } : { valign: "bottom" }));
    return objects;
  };
  const masters = [
    { title: MASTERS.title, background: { color: c.bg }, objects: titleObjects() },
    { title: MASTERS.section, background: { color: c.surface }, objects: [rect(g, heroTop - 0.25, 1.2, 0.07, c.accent), ...(titles ? [placeholder(heroBox, pt("statement"), { valign: "top" })] : [])] },
    {
      title: MASTERS.content, background: { color: c.bg },
      objects: titles ? [placeholder(titleBox, pt("title"))] : [],
      slideNumber: { x: r3(W - g - 0.8), y: r3(H - 0.42), w: 0.8, h: 0.3, fontFace: f.mono, fontSize: pt("chrome"), color: c["ink-3"], align: "right" },
    },
    { title: MASTERS.close, background: { color: c.bg }, objects: [rect(0, H - 0.12, W, 0.12, c.accent), ...(titles ? [placeholder(heroBox, pt("hero"), { valign: "bottom" })] : [])] },
  ];

  // ---- sections: the opening, one per section slide, and the appendix ----
  const sections = [];
  const sectionName = (want) => { let name = want.trim().slice(0, 60) || "Section", n = 2; while (sections.some((s) => s.title === name)) name = `${want.trim().slice(0, 56)} ${n++}`; sections.push({ title: name }); return name; };

  const slides = [];
  let current = null, appendix = false;
  for (const [i, slide] of list(deck?.slides).entries()) {
    if (!isObject(slide)) continue;
    const id = text(slide.id) ? slide.id : `slides[${i}]`;
    if (slide.appendix && !appendix) { appendix = true; current = sectionName("Appendix"); }
    else if (slide.treatment === "section" && !appendix) current = sectionName(text(slide.title) ? slide.title : "Section");
    else if (current === null) current = sectionName(text(plan?.title) ? plan.title : text(deck?.name) ? deck.name : "Deck");
    const master = masterOf(slide.treatment);
    const ops = [];
    const region = regions[master];
    if (titles && text(slide.title)) {
      ops.push({ op: "text", text: slide.title, options: { placeholder: "title" } });
      const box = master === MASTERS.content ? titleBox : heroBox;
      const size = master === MASTERS.content ? pt("title") : master === MASTERS.section ? pt("statement") : pt("hero");
      estimate(id, "the title", [{ text: slide.title, pt: size }], box);
    }
    layoutBlocks(slide, id, region, ops);
    if (isObject(slide.notes) && text(slide.notes.said)) ops.push({ op: "notes", text: slide.notes.said });
    slides.push({ id, master, section: current, ops });
  }

  function estimate(slide, what, paras, box) {
    const { lines, heightIn } = estimateLines(paras, Math.max(0.1, box.w - 0.2));
    const fits = heightIn <= box.h - 0.1 + 1e-9;
    estimates.push({ slide, box: what, lines, heightIn, boxIn: box.h, fits });
  }

  /** Lay a slide's blocks out in its region: words left, a visual right; each column a stack. */
  function layoutBlocks(slide, id, region, ops) {
    const blocks = list(slide.blocks).filter(isObject);
    if (!blocks.length) return;
    const visuals = blocks.filter((b) => VISUAL.has(b.kind)), words = blocks.filter((b) => !VISUAL.has(b.kind));
    const columns = [];
    if (visuals.length && words.length) {
      const left = r3((region.w - gap) * 0.38);
      columns.push([{ ...region, w: left }, words], [{ ...region, x: r3(region.x + left + gap), w: r3(region.w - left - gap) }, visuals]);
    } else columns.push([region, blocks]);
    for (const [box, stack] of columns) {
      const each = r3((box.h - gap * (stack.length - 1)) / stack.length);
      stack.forEach((block, n) => {
        const cell = { x: box.x, y: r3(box.y + n * (each + gap)), w: box.w, h: each };
        // Order on the slide follows the deck's order, column by column.
        ops.push(...blockOps(block, cell, slide, id));
      });
    }
  }

  /** One block's ops inside its cell. */
  function blockOps(block, cell, slide, id) {
    const at = () => ({ x: cell.x, y: cell.y, w: cell.w, h: cell.h });
    const textBox = (extra = {}) => ({ ...at(), fontFace: f.body, fontSize: pt("body"), color: c.ink, valign: "top", align: "left", isTextBox: true, ...extra });
    const statement = slide.treatment === "statement";
    switch (block.kind) {
      case "text": {
        const size = statement ? pt("statement") : pt("body");
        estimate(id, "a text block", [{ text: block.text, pt: size }], cell);
        return [{ op: "text", text: String(block.text), options: textBox({ fontSize: size, color: statement ? c.ink : c["ink-2"], ...(statement ? { fontFace: f.display, bold: true } : {}) }) }];
      }
      case "points": {
        const items = list(block.items).map(String);
        const numbered = slide.treatment === "steps";
        estimate(id, "a points block", items.map((t) => ({ text: t, pt: pt("body") })), { ...cell, w: cell.w - 0.4 });
        return [{ op: "points", runs: items.map((t, n) => ({ text: t, options: { bullet: numbered ? { type: "number" } : true, ...(n < items.length - 1 ? { breakLine: true } : {}) } })), options: textBox({ paraSpaceAfter: 8 }) }];
      }
      case "number": {
        const runs = [{ text: String(block.value), options: { fontFace: f.display, fontSize: pt("number"), bold: true, color: c["accent-ink"], ...(text(block.unit) || text(block.label) ? { breakLine: !text(block.unit) } : {}) } }];
        if (text(block.unit)) runs.push({ text: ` ${block.unit}`, options: { fontSize: Math.round(pt("number") * 0.4), color: c["ink-2"], ...(text(block.label) ? { breakLine: true } : {}) } });
        if (text(block.label)) runs.push({ text: block.label, options: { fontSize: pt("body"), color: c["ink-2"] } });
        estimate(id, "a number block", [{ text: String(block.value), pt: pt("number") }, ...(text(block.label) ? [{ text: block.label, pt: pt("body") }] : [])], cell);
        return [{ op: "text", text: runs, options: textBox({ valign: "middle" }) }];
      }
      case "quote": {
        const size = Math.round(pt("statement") * 0.75);
        const runs = [{ text: `“${block.text}”`, options: { italic: true, fontFace: f.display, fontSize: size, color: c.ink, ...(text(block.by) ? { breakLine: true } : {}) } }];
        if (text(block.by)) runs.push({ text: block.by, options: { fontSize: pt("small"), color: c["ink-3"] } });
        estimate(id, "a quote block", [{ text: block.text, pt: size }, ...(text(block.by) ? [{ text: block.by, pt: pt("small") }] : [])], cell);
        return [{ op: "text", text: runs, options: textBox({ valign: "middle" }) }];
      }
      case "code": {
        const lines = String(block.text).replace(/\s+$/, "").split("\n");
        estimate(id, "a code block", lines.map((t) => ({ text: t || " ", pt: pt("code") })), cell);
        return [{ op: "text", text: lines.map((t, n) => ({ text: t || " ", options: n < lines.length - 1 ? { breakLine: true } : {} })), options: textBox({ fontFace: f.mono, fontSize: pt("code"), color: c.ink, fill: { color: c.surface } }) }];
      }
      case "compare": {
        const half = r3((cell.w - gap) / 2);
        return ["left", "right"].map((side, n) => {
          const s = isObject(block[side]) ? block[side] : {};
          const runs = [];
          if (text(s.title)) runs.push({ text: s.title, options: { bold: true, fontFace: f.display, color: n ? c["accent-ink"] : c.ink, breakLine: true } });
          if (text(s.text)) runs.push({ text: s.text, options: { color: c["ink-2"], breakLine: true } });
          for (const item of list(s.items).map(String)) runs.push({ text: item, options: { bullet: true, breakLine: true } });
          if (runs.length) delete runs.at(-1).options.breakLine;
          const box = { x: r3(cell.x + n * (half + gap)), y: cell.y, w: half, h: cell.h };
          estimate(id, `the compare block's ${side}`, runs.map((r) => ({ text: r.text, pt: pt("body") })), box);
          return { op: "text", text: runs.length ? runs : [{ text: " ", options: {} }], options: { ...textBox(), ...box } };
        });
      }
      case "table": {
        const columns = list(block.columns).map(String), rows = list(block.rows).filter(Array.isArray);
        const n = Math.max(1, columns.length);
        const rowH = r3(Math.min(0.55, cell.h / (rows.length + 1)));
        const size = Math.min(pt("small"), Math.max(9, Math.round(rowH * 72 * 0.5)));
        const head = columns.map((col) => ({ text: col, options: { bold: true, color: c.ink, fill: { color: c["accent-soft"] } } }));
        const body = rows.map((row) => row.map((cellText) => ({ text: String(cellText), options: { color: c["ink-2"] } })));
        return [{
          op: "table",
          rows: [head, ...body],
          options: { x: cell.x, y: cell.y, w: cell.w, h: r3(rowH * (rows.length + 1)), colW: Array.from({ length: n }, () => r3(cell.w / n)), rowH, fontFace: f.body, fontSize: size, color: c.ink, valign: "middle", border: { type: "solid", pt: 0.75, color: c.rule } },
        }];
      }
      case "chart": {
        const type = block.type ?? "bar";
        if (!CHART_TYPES.includes(type)) { problem(FINDINGS.CHART_TYPE, `chart type ${JSON.stringify(type)}: this builder writes ${CHART_TYPES.join(", ")}`, id); return []; }
        let series = list(block.series).filter(isObject);
        if (type === "pie" && series.length > 1) { problem(FINDINGS.PIE_SERIES, `a pie chart of ${series.length} series: only '${series[0].name}' is drawn; a bar chart shows them all`, id); series = series.slice(0, 1); }
        const below = series.find((s) => list(s.values).some((v) => Number(v) < 0));
        if (below) { problem(FINDINGS.CHART_NEGATIVE, `series '${below.name}' holds ${list(below.values).find((v) => Number(v) < 0)}: a value below 0 is drawn by neither target, so show a fall as two bars (before and after) or as a table`, id); return []; }
        const categories = list(block.categories).map(String);
        const palette = () => [c.accent, c["ink-2"], c["accent-ink"], c.line, c["ink-3"], c["accent-soft"]];
        const options = {
          x: cell.x, y: cell.y, w: cell.w, h: cell.h,
          chartColors: palette(), showLegend: type === "pie" || series.length > 1, legendPos: "b", legendColor: c["ink-2"], legendFontFace: f.body, legendFontSize: Math.round(pt("small") * 0.8),
          showTitle: false,
          altText: `${type} chart: ${series.map((s) => s.name).join(", ")} by ${categories.join(", ")}${text(block.unit) ? ` (${block.unit})` : ""}`,
        };
        if (type === "pie") Object.assign(options, { showPercent: true, dataLabelColor: c.bg, dataLabelFontFace: f.body });
        else {
          Object.assign(options, {
            catAxisLabelColor: c["ink-2"], catAxisLabelFontFace: f.body, catAxisLabelFontSize: Math.round(pt("small") * 0.8),
            valAxisLabelColor: c["ink-2"], valAxisLabelFontFace: f.body, valAxisLabelFontSize: Math.round(pt("small") * 0.8),
            valGridLine: { color: c.rule, size: 0.5 }, catGridLine: { style: "none" }, catAxisLineColor: c.line, valAxisLineShow: false,
          });
          if (type === "bar") options.barDir = "col";
          if (type === "line") Object.assign(options, { lineSize: 2, lineDataSymbol: "circle", lineDataSymbolSize: 6 });
          if (text(block.unit)) Object.assign(options, { showValAxisTitle: true, valAxisTitle: block.unit, valAxisTitleColor: c["ink-3"], valAxisTitleFontFace: f.body, valAxisTitleFontSize: Math.round(pt("small") * 0.8) });
        }
        return [{ op: "chart", type, data: series.map((s) => ({ name: String(s.name), labels: [...categories], values: list(s.values).map(Number) })), options }];
      }
      case "image": case "figure": case "clip": {
        const seen = isObject(slide.notes) && text(slide.notes.seen) ? slide.notes.seen : "";
        let asset, alt, named;
        if (block.kind === "figure") {
          // The slide is written fully built: a figure stepped through beats ends on its last one.
          const beat = text(block.beat) ? block.beat : list(block.beats).filter(text).at(-1);
          const held = beat ? pick(figureBeats, `${block.name}.${beat}`) : undefined;
          asset = held ?? pick(figures, block.name);
          alt = seen || `the figure ${block.name}`;
          named = `the still of '${block.name}'`;
          if (!asset) { problem(FINDINGS.FIGURE_STILL, `figure '${block.name}' has no still to place: take it with pt still ${block.name}, then build again`, id); return []; }
          if (beat && !held) problem(FINDINGS.FIGURE_BEAT, `figure '${block.name}' is held at the beat '${beat}' on the web and no still of that beat was found (${block.name}.${beat}.${look.dark ? "dark" : "light"}.png in the stills folder): the .pptx shows the figure's hero still`, id);
          else if (!beat && typeof block.at === "number") problem(FINDINGS.FIGURE_BEAT, `figure '${block.name}' is held at a point of its own on the web (at ${block.at}), and a still is named by its beat: the .pptx shows the figure's hero still`, id);
        } else {
          const src = block.kind === "clip" ? block.poster : block.src;
          asset = pick(images, src);
          alt = block.kind === "clip" ? `poster frame of the clip ${block.src}${seen ? `: ${seen}` : ""}` : text(block.alt) ? block.alt : seen;
          named = `'${src}'`;
          if (!asset) { problem(FINDINGS.IMAGE, `${block.kind === "clip" ? "the clip's poster" : "the image"} '${src}' is not there`, id); return []; }
        }
        // With no size to fit it by, the picture takes its whole cell: said, since a cell is rarely the picture's shape.
        if (!(asset.width > 0 && asset.height > 0)) problem(FINDINGS.IMAGE_SIZE, `the size of ${named} could not be read (PNG, JPEG and GIF are): it fills its cell and may be stretched, so look at it in the render, or save it as a PNG`, id);
        return [{ op: "image", path: asset.path, options: { ...containIn(at(), asset.width, asset.height), altText: alt } }];
      }
      default:
        return [];
    }
  }

  for (const e of estimates.filter((x) => !x.fits)) problems.push({ code: FINDINGS.OVERFLOW, message: `slide '${e.slide}': ${e.box} is estimated at ${e.lines} lines, about ${e.heightIn} in, in a box ${e.boxIn} in high (an estimate from average glyph width, not a measurement)`, slide: e.slide, estimate: true });
  return {
    schema: 1,
    name: deck?.name ?? null,
    title: text(plan?.title) ? plan.title : deck?.name ?? "",
    layout: { name: `PT_${aspect.replace(":", "x")}`, width: W, height: H },
    fonts: { headFontFace: f.display, bodyFontFace: f.body },
    masters, sections, slides,
    counts: {
      tables: slides.reduce((n, s) => n + s.ops.filter((o) => o.op === "table").length, 0),
      charts: slides.reduce((n, s) => n + s.ops.filter((o) => o.op === "chart").length, 0),
    },
    estimates,
    problems,
  };
}

// ---- reading a written file back ----

const ENTITY = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : pick(ENTITY, e) ?? m));
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]));
const runsOf = (xml) => decode([...xml.matchAll(/<a:t>([^<]*)<\/a:t>|<a:t\/>/g)].map((m) => m[1] ?? "").join(""));
const resolveTarget = (from, target) => {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const p of target.split("/")) { if (p === "..") parts.pop(); else if (p !== ".") parts.push(p); }
  return parts.join("/");
};
function relsOf(zip, part) {
  const dir = part.split("/").slice(0, -1).join("/"), base = part.split("/").at(-1);
  const file = `${dir}/_rels/${base}.rels`;
  if (!zip.has(file)) return [];
  return [...zip.text(file).matchAll(/<Relationship\b[^>]*>/g)].map((m) => attrs(m[0])).map((a) => ({ id: a.Id, type: a.Type ?? "", target: a.TargetMode === "External" ? a.Target : resolveTarget(part, a.Target ?? "") }));
}
const paragraphs = (xml) => [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((m) => ({ bullet: /<a:bu(?:Char|AutoNum)\b/.test(m[1]), text: runsOf(m[1]) }));

/**
 * Every slide of a written .pptx as text, in the presentation's order.
 * @param {ReturnType<import("./zip.mjs").readZip>} zip
 */
export function dumpPptx(zip) {
  let order = [];
  if (zip.has("ppt/presentation.xml")) {
    const rels = new Map(relsOf(zip, "ppt/presentation.xml").map((r) => [r.id, r.target]));
    order = [...zip.text("ppt/presentation.xml").matchAll(/<p:sldId\b[^>]*>/g)].map((m) => rels.get(attrs(m[0])["r:id"])).filter(Boolean);
  }
  if (!order.length) order = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
  const slides = order.map((part, i) => {
    const xml = zip.text(part);
    const rels = relsOf(zip, part);
    const relTarget = (id) => rels.find((r) => r.id === id)?.target;
    const out = { n: i + 1, part, title: null, texts: [], tables: [], charts: [], images: [], notes: "" };
    for (const m of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>|<p:graphicFrame>([\s\S]*?)<\/p:graphicFrame>|<p:pic>([\s\S]*?)<\/p:pic>/g)) {
      if (m[1] !== undefined) {
        // The slide number is the master's furniture, not the slide's text.
        if (/<p:ph\b[^>]*type="sldNum"|<a:fld\b[^>]*type="slidenum"/.test(m[1])) continue;
        const paras = paragraphs(m[1]).filter((p) => p.text !== "");
        if (/<p:ph\b[^>]*type="(?:title|ctrTitle)"/.test(m[1])) out.title = paras.map((p) => p.text).join(" ");
        else out.texts.push(...paras);
      } else if (m[2] !== undefined) {
        if (/<a:tbl>/.test(m[2])) out.tables.push([...m[2].matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map((r) => [...r[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map((cell) => paragraphs(cell[1]).map((p) => p.text).join(" "))));
        const chart = /<c:chart\b[^>]*r:id="([^"]+)"/.exec(m[2]);
        if (chart) {
          const target = relTarget(chart[1]);
          const cx = target && zip.has(target) ? zip.text(target) : "";
          const type = /<c:(bar|line|pie|area|doughnut|scatter|radar|bubble)(?:3D)?Chart>/.exec(cx)?.[1] ?? "unknown";
          // The chart's own title sits before the plot area; an axis title sits inside it.
          const title = /<c:title>([\s\S]*?)<\/c:title>/.exec(cx.split("<c:plotArea>")[0]);
          const series = [...cx.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map((s) => decode(/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s[1])?.[1] ?? ""));
          out.charts.push({ part: target ?? null, type, title: title ? runsOf(title[1]) : "", series });
        }
      } else {
        out.images.push({ alt: attrs(/<p:cNvPr\b[^>]*>/.exec(m[3])?.[0] ?? "").descr ?? "" });
      }
    }
    const notes = rels.find((r) => r.type.endsWith("/notesSlide"));
    if (notes && zip.has(notes.target)) {
      const body = [...zip.text(notes.target).matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].find((s) => /<p:ph\b[^>]*type="body"/.test(s[1]));
      out.notes = body ? paragraphs(body[1]).map((p) => p.text).join("\n").trim() : "";
    }
    return out;
  });
  return {
    slides,
    tableParts: slides.reduce((n, s) => n + s.tables.length, 0),
    chartParts: zip.names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n)).length,
  };
}

/** The dump as Markdown, one section per slide: what text.md holds. */
export function dumpMarkdown(dump) {
  const out = [];
  for (const s of dump.slides) {
    out.push(`## Slide ${s.n}${s.title ? `: ${s.title}` : ""}`, "");
    for (const p of s.texts) out.push(p.bullet ? `- ${p.text}` : p.text);
    s.tables.forEach((rows, t) => {
      out.push("", `Table ${t + 1}:`, "");
      rows.forEach((row, r) => {
        out.push(`| ${row.map((cell) => cell.replace(/\|/g, "\\|")).join(" | ")} |`);
        if (r === 0) out.push(`|${row.map(() => "---").join("|")}|`);
      });
    });
    s.charts.forEach((ch, n) => out.push("", `Chart ${n + 1} (${ch.type})${ch.title ? `: ${ch.title}` : ""}; series: ${ch.series.join(", ") || "none"}`));
    for (const img of s.images) out.push("", `Image: ${img.alt || "(no alt text)"}`);
    out.push("", "Notes:", s.notes || "(none)", "");
  }
  return out.join("\n");
}

const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Hold a dump to the deck it was written from.
 * @param {object} deck
 * @param {ReturnType<typeof dumpPptx>} dump
 * @param {{ titles?: boolean }} [options] `titles: false` when the file was written without them
 * @returns {{ ok: boolean, findings: object[], slides: number, tables: number, charts: number, pass: string | null }}
 */
export function checkDump(deck, dump, { titles = true } = {}) {
  const findings = [];
  const bad = (code, message, slide) => findings.push(slide ? { code, message: `slide '${slide}': ${message}`, slide } : { code, message });
  const slides = list(deck?.slides).filter(isObject);
  if (dump.slides.length !== slides.length) bad(FINDINGS.COUNT, `the file has ${count(dump.slides.length, "slide")} and the deck ${slides.length}`);
  slides.forEach((slide, i) => {
    const id = text(slide.id) ? slide.id : `slides[${i}]`;
    const got = dump.slides[i];
    if (!got) return;
    if (titles && text(slide.title) && norm(got.title) !== norm(slide.title)) bad(FINDINGS.ORDER, `slide ${i + 1} of the file is titled ${JSON.stringify(got.title ?? "")}, and the deck's slide ${i + 1} is ${JSON.stringify(slide.title)}`, id);
    const blocks = list(slide.blocks).filter(isObject);
    const want = (kind) => blocks.filter((b) => b.kind === kind && (kind !== "chart" || CHART_TYPES.includes(b.type ?? "bar"))).length;
    if (got.tables.length < want("table")) bad(FINDINGS.TABLE, `${count(want("table"), "table block")} and ${count(got.tables.length, "native table")} in the file`, id);
    if (got.charts.length < want("chart")) bad(FINDINGS.CHART, `${count(want("chart"), "chart block")} and ${count(got.charts.length, "native chart")} in the file`, id);
    const said = isObject(slide.notes) && text(slide.notes.said) ? slide.notes.said : null;
    if (said && !norm(got.notes).includes(norm(said))) bad(FINDINGS.NOTES, got.notes ? "the file's notes are not what notes.said says" : "notes.said is not in the file's notes", id);
  });
  dump.slides.forEach((s, i) => {
    const id = text(slides[i]?.id) ? slides[i].id : `file slide ${s.n}`;
    const lines = [s.title ?? "", ...s.texts.map((p) => p.text), ...s.tables.flat(2), ...s.charts.flatMap((ch) => [ch.title, ...ch.series]), ...s.images.map((img) => img.alt), ...s.notes.split("\n")];
    for (const line of lines) {
      const m = PLACEHOLDER.exec(line);
      if (m) bad(FINDINGS.PLACEHOLDER, `placeholder text "${m[0]}" in "${line.slice(0, 80)}"`, id);
    }
  });
  const ok = findings.length === 0;
  return { ok, findings, slides: dump.slides.length, tables: dump.tableParts, charts: dump.chartParts, pass: ok ? pptxPass(dump.slides.length, dump.tableParts, dump.chartParts) : null };
}
