// The .pptx builder: the plan it writes from (native tables and charts, boxes
// inside the slide, no option object shared), the builder's calls against a
// recording stand-in for the library, the look's tokens, the ZIP reader, the
// checks on the text read back, and the LibreOffice render's three outcomes.
// No network and no LibreOffice: the library, the builder's run, soffice and
// pdftoppm are stand-ins here, so what is checked is what the code decides.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { REPO, tempDir, tempRepo } from "./helpers.mjs";

const DOCS = path.join(REPO, "plugins", "agentic-engineering", "skills", "docs");
const lib = (f) => path.join(DOCS, "scripts", "lib", f);
// an absolute path is no import specifier on Windows: a file URL is
const mod = (f) => pathToFileURL(lib(f)).href;
const { planPptx, dumpPptx, dumpMarkdown, checkDump, pptxPass, estimateLines, containIn, BLOCKING, FINDINGS, MASTERS, PLACEHOLDER } = await import(mod("deck-pptx.mjs"));
const { resolveLook, mergeLook, tokensIn, hexOf, familyOf, KIT_COLOURS, KIT_FONTS, COLOUR_ROLES } = await import(mod("deck-look.mjs"));
const { readZip, ZipError } = await import(mod("zip.mjs"));
const { findSoffice, sofficeArgs, pdfPages, runTool } = await import(mod("office.mjs"));
const { lockHash } = await import(mod("studio.mjs"));
const { pptxLayout, pptxDownload } = await import(mod("pptx-home.mjs"));
const { applySpec, main: writeMain } = await import(pathToFileURL(path.join(DOCS, "pptx", "write.mjs")).href);
const { pptx, render, RENDER_SAYS, VISUAL, imageSize } = await import(pathToFileURL(path.join(DOCS, "scripts", "commands", "deck-pptx.mjs")).href);
const { makeContext } = await import(pathToFileURL(path.join(DOCS, "scripts", "commands", "deck.mjs")).href);

const NAME = "q3-pricing";
const PNG = (w, h) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write("IHDR", 12, "latin1"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

/** A deck with one slide of every treatment. */
function everyTreatment() {
  const s = (id, treatment, title, blocks = [], said = `What I say on ${id}.`) => ({ id, beats: ["b1"], title, treatment, tier: "standard", seconds: 30, notes: { seen: `what ${id} shows`, said }, blocks });
  return {
    schema: 1, plan: NAME, medium: "deck", name: NAME, path: "full", status: "designed", targets: ["pptx"], delivery: "live", aspect: "16:9", minutes: 20,
    slides: [
      { ...s("title", "title", "Pricing moves to usage this quarter", [{ kind: "text", text: "A short pre-read for the board" }]), beats: [], frame: "title" },
      { ...s("part-one", "section", "Where the money comes from today"), beats: [], frame: "section" },
      s("claim", "statement", "Usage pricing pays for the heaviest customers", [{ kind: "text", text: "The top decile pays a third of the bill." }]),
      s("revenue", "number", "Revenue per seat rose by a fifth", [{ kind: "number", value: 21, unit: "%", label: "rise in revenue per seat", claim: "c1" }]),
      s("why", "points", "Three reasons the change holds up", [{ kind: "points", items: ["Costs follow usage", "Small teams pay less", "Churn fell in the pilot"] }]),
      s("how", "steps", "The rollout runs in three steps", [{ kind: "points", items: ["Announce", "Migrate", "Retire seats"] }]),
      s("versus", "compare", "Seats against usage, side by side", [{ kind: "compare", left: { title: "Seats", items: ["Flat"] }, right: { title: "Usage", text: "Follows cost", items: ["Fair"] } }]),
      s("tiers", "table", "The new tiers cost less for most teams", [{ kind: "table", columns: ["Tier", "Price"], rows: [["Starter", 0], ["Team", 12]], claim: "c1" }]),
      s("growth", "chart", "Orders grew while latency stayed flat", [{ kind: "points", items: ["Orders up"] }, { kind: "chart", type: "bar", categories: ["Q1", "Q2"], series: [{ name: "Orders", values: [1, 2] }, { name: "Refunds", values: [0, 1] }], unit: "k", claim: "c1" }]),
      s("trend", "chart", "Latency held flat across the quarter", [{ kind: "chart", type: "line", categories: ["W1", "W2", "W3"], series: [{ name: "p95", values: [3, 2, 2] }], claim: "c1" }]),
      s("mix", "chart", "Most revenue now comes from usage", [{ kind: "chart", type: "pie", categories: ["Usage", "Seats"], series: [{ name: "Share", values: [70, 30] }], claim: "c1" }]),
      s("flow", "figure", "Each order flows through the queue once", [{ kind: "figure", name: "job-queue" }]),
      s("demo", "clip", "The new checkout takes four seconds", [{ kind: "clip", src: "media/demo.mp4", poster: "media/demo.png", seconds: 4 }]),
      s("shot", "figure", "The dashboard shows the new tiers plainly", [{ kind: "image", src: "media/dash.png", alt: "the pricing dashboard" }]),
      s("voice", "quote", "Customers asked for this change first", [{ kind: "quote", text: "Charge us for what we use.", by: "a pilot customer", claim: "c1" }]),
      s("api", "code", "The meter is one call in the client", [{ kind: "code", text: "meter.add(order)\nmeter.flush()", lang: "js" }]),
      s("close", "close", "Approve the move to usage pricing today"),
    ],
  };
}
const ASSETS = {
  figures: { "job-queue": { path: "/repo/docs/figures/job-queue.light.png", width: 1600, height: 900 } },
  images: { "media/demo.png": { path: "/repo/media/demo.png", width: 1280, height: 720 }, "media/dash.png": { path: "/repo/media/dash.png", width: 800, height: 1000 } },
};
const LOOK = resolveLook({});
const opsOf = (spec, id) => spec.slides.find((s) => s.id === id).ops;

/** Every object and array in a value, by identity, with where it was met. */
function objects(value, where = "spec", seen = new Map()) {
  if (value && typeof value === "object") {
    if (seen.has(value)) return { seen, shared: [seen.get(value), where] };
    seen.set(value, where);
    for (const [k, v] of Object.entries(value)) {
      const r = objects(v, `${where}.${k}`, seen);
      if (r.shared) return r;
    }
  }
  return { seen, shared: null };
}

test("planPptx: one master per frame, the layout per aspect, and every treatment's ops", () => {
  const deck = everyTreatment();
  const spec = planPptx(deck, { title: "Q3 pricing" }, LOOK, ASSETS);
  assert.deepEqual(spec.layout, { name: "PT_16x9", width: 13.333, height: 7.5 });
  assert.deepEqual(planPptx({ ...deck, aspect: "4:3" }, null, LOOK, ASSETS).layout, { name: "PT_4x3", width: 10, height: 7.5 });
  assert.deepEqual(spec.masters.map((m) => m.title), [MASTERS.title, MASTERS.section, MASTERS.content, MASTERS.close]);
  assert.deepEqual(spec.slides.map((s) => s.master).filter((m, i, a) => a.indexOf(m) === i), [MASTERS.title, MASTERS.section, MASTERS.content, MASTERS.close]);
  assert.deepEqual(spec.problems.filter((p) => p.code !== FINDINGS.OVERFLOW), []);
  assert.deepEqual(spec.sections.map((s) => s.title), ["Q3 pricing", "Where the money comes from today"]);

  for (const slide of spec.slides) {
    assert.deepEqual(slide.ops[0], { op: "text", text: deck.slides.find((s) => s.id === slide.id).title, options: { placeholder: "title" } }, `${slide.id}: the title fills the master's title placeholder`);
    assert.deepEqual(slide.ops.at(-1), { op: "notes", text: `What I say on ${slide.id}.` }, `${slide.id}: notes.said is the speaker notes`);
  }
  // Tables and charts are native, never pictures.
  assert.deepEqual(opsOf(spec, "tiers").map((o) => o.op), ["text", "table", "notes"]);
  const table = opsOf(spec, "tiers")[1];
  assert.deepEqual(table.rows.map((r) => r.map((c) => c.text)), [["Tier", "Price"], ["Starter", "0"], ["Team", "12"]]);
  assert.equal(table.rows[0][0].options.bold, true);
  for (const [id, type] of [["growth", "bar"], ["trend", "line"], ["mix", "pie"]]) {
    const chart = opsOf(spec, id).find((o) => o.op === "chart");
    assert.equal(chart.type, type, id);
    assert.ok(!opsOf(spec, id).some((o) => o.op === "image"), `${id}: a chart is never an image`);
  }
  assert.deepEqual(opsOf(spec, "growth").find((o) => o.op === "chart").data, [{ name: "Orders", labels: ["Q1", "Q2"], values: [1, 2] }, { name: "Refunds", labels: ["Q1", "Q2"], values: [0, 1] }]);
  assert.equal(spec.counts.tables, 1);
  assert.equal(spec.counts.charts, 3);
  // A figure is its still, a clip its poster, an image itself, each fitted whole with alt text.
  const still = opsOf(spec, "flow").find((o) => o.op === "image");
  assert.equal(still.path, ASSETS.figures["job-queue"].path);
  assert.equal(still.options.altText, "what flow shows");
  assert.ok(Math.abs(still.options.w / still.options.h - 16 / 9) < 0.01, "the still keeps its shape");
  assert.equal(opsOf(spec, "demo").find((o) => o.op === "image").path, ASSETS.images["media/demo.png"].path);
  assert.match(opsOf(spec, "demo").find((o) => o.op === "image").options.altText, /^poster frame of the clip media\/demo\.mp4/);
  assert.equal(opsOf(spec, "shot").find((o) => o.op === "image").options.altText, "the pricing dashboard");
});

test("planPptx: bullets are runs, never a typed bullet, and steps are numbered", () => {
  const spec = planPptx(everyTreatment(), null, LOOK, ASSETS);
  const points = opsOf(spec, "why").find((o) => o.op === "points");
  assert.deepEqual(points.runs.map((r) => r.text), ["Costs follow usage", "Small teams pay less", "Churn fell in the pilot"]);
  assert.ok(points.runs.every((r) => r.options.bullet === true));
  assert.deepEqual(points.runs.map((r) => r.options.breakLine === true), [true, true, false]);
  assert.ok(opsOf(spec, "how").find((o) => o.op === "points").runs.every((r) => r.options.bullet.type === "number"));
  const typed = /^[\u2022\u2023\u25e6\u2043\u2219\-*] /;
  for (const slide of spec.slides) for (const op of slide.ops) {
    const runs = op.op === "points" ? op.runs : Array.isArray(op.text) ? op.text : [{ text: op.text ?? "" }];
    for (const run of runs) assert.doesNotMatch(String(run.text), typed, `${slide.id}: a typed bullet`);
  }
});

test("planPptx: every box lies inside the slide, and no option object is shared", () => {
  for (const aspect of ["16:9", "4:3"]) {
    const spec = planPptx({ ...everyTreatment(), aspect }, null, LOOK, ASSETS);
    const { width: W, height: H } = spec.layout;
    const inside = (o, where) => {
      if (!o || o.x === undefined) return;
      assert.ok(o.x >= 0 && o.y >= 0 && o.w > 0 && o.h > 0, `${where}: ${JSON.stringify(o)}`);
      assert.ok(o.x + o.w <= W + 1e-6 && o.y + o.h <= H + 1e-6, `${where} runs off a ${W}x${H} slide: ${JSON.stringify({ x: o.x, y: o.y, w: o.w, h: o.h })}`);
    };
    for (const m of spec.masters) {
      for (const obj of m.objects) inside(obj.rect ?? obj.placeholder?.options, `${aspect} ${m.title}`);
      inside(m.slideNumber, `${aspect} ${m.title} slide number`);
    }
    for (const s of spec.slides) for (const op of s.ops) inside(op.options, `${aspect} ${s.id} ${op.op}`);
    const { shared } = objects(spec);
    assert.equal(shared, null, `one object in two places: ${shared}`);
  }
});

test("planPptx: a missing still or image is a finding that names the fix, and --no-titles leaves every title off", () => {
  const spec = planPptx(everyTreatment(), null, LOOK, { images: ASSETS.images });
  const missing = spec.problems.find((p) => p.code === FINDINGS.FIGURE_STILL);
  assert.equal(missing.message, "slide 'flow': figure 'job-queue' has no still to place: take it with pt still job-queue, then build again");
  assert.equal(planPptx(everyTreatment(), null, LOOK, { figures: ASSETS.figures }).problems.filter((p) => p.code === FINDINGS.IMAGE).length, 2);
  const bare = planPptx(everyTreatment(), null, LOOK, { ...ASSETS, titles: false });
  assert.ok(bare.slides.every((s) => !s.ops.some((o) => o.options?.placeholder === "title")));
  assert.ok(bare.masters.every((m) => !m.objects.some((o) => o.placeholder)), "no empty title placeholder for PowerPoint to prompt in");
  const pie = planPptx({ ...everyTreatment(), slides: [{ id: "p", treatment: "chart", title: "Two series on one pie chart", blocks: [{ kind: "chart", type: "pie", categories: ["a", "b"], series: [{ name: "x", values: [1, 2] }, { name: "y", values: [2, 1] }] }] }] }, null, LOOK);
  assert.equal(pie.problems[0].code, FINDINGS.PIE_SERIES);
  assert.equal(pie.slides[0].ops.find((o) => o.op === "chart").data.length, 1);
});

test("the line estimate is an estimate, and an image is fitted whole", () => {
  assert.deepEqual(estimateLines([{ text: "x".repeat(10), pt: 72 }], 1), { lines: 10, heightIn: 12 });
  const spec = planPptx({ aspect: "16:9", slides: [{ id: "long", treatment: "points", title: "A slide with far too much to say on it", blocks: [{ kind: "text", text: "word ".repeat(400) }] }] }, null, LOOK);
  const over = spec.problems.find((p) => p.code === FINDINGS.OVERFLOW);
  assert.ok(over.estimate);
  assert.match(over.message, /an estimate from average glyph width, not a measurement/);
  assert.deepEqual(containIn({ x: 0, y: 0, w: 4, h: 2 }, 100, 100), { x: 1, y: 0, w: 2, h: 2 });
});

test("applySpec calls the library in order, with copies of every option object", () => {
  const calls = [];
  const record = (target) => new Proxy({}, {
    get: (_, name) => (...args) => { calls.push([target, name, ...args]); return name === "addSlide" ? record("slide") : undefined; },
    set: (_, name, value) => { calls.push([target, `set ${String(name)}`, value]); return true; },
  });
  const spec = planPptx({ name: NAME, aspect: "16:9", slides: [
    { id: "t", treatment: "title", title: "Pricing moves to usage this quarter", notes: { said: "Hello." } },
    { id: "tab", treatment: "table", title: "The new tiers cost less for most teams", blocks: [{ kind: "points", items: ["Most pay less"] }, { kind: "table", columns: ["A"], rows: [["1"]] }] },
    { id: "ch", treatment: "chart", title: "Orders grew while latency stayed flat", blocks: [{ kind: "chart", categories: ["Q1"], series: [{ name: "Orders", values: [1] }] }] },
    { id: "f", treatment: "figure", title: "Each order flows through the queue once", blocks: [{ kind: "figure", name: "job-queue" }] },
  ] }, { title: "Q3 pricing" }, LOOK, ASSETS);
  applySpec(record("pres"), spec);
  assert.deepEqual(calls.map(([t, n]) => `${t}.${n}`), [
    "pres.defineLayout", "pres.set layout", "pres.set title", "pres.set theme",
    "pres.defineSlideMaster", "pres.defineSlideMaster", "pres.defineSlideMaster", "pres.defineSlideMaster",
    "pres.addSection",
    "pres.addSlide", "slide.addText", "slide.addNotes",
    "pres.addSlide", "slide.addText", "slide.addText", "slide.addTable",
    "pres.addSlide", "slide.addText", "slide.addChart",
    "pres.addSlide", "slide.addText", "slide.addImage",
  ]);
  assert.deepEqual(calls[0][2], { name: "PT_16x9", width: 13.333, height: 7.5 });
  assert.equal(calls[1][2], "PT_16x9");
  assert.deepEqual(calls[3][2], { headFontFace: "Arial", bodyFontFace: "Arial" });
  assert.deepEqual(calls[9][2], { masterName: MASTERS.title, sectionTitle: "Q3 pricing" });
  assert.deepEqual(calls[10].slice(2), ["Pricing moves to usage this quarter", { placeholder: "title" }]);
  const chart = calls.find(([, n]) => n === "addChart");
  assert.equal(chart[2], "bar");
  assert.deepEqual(chart[3], [{ name: "Orders", labels: ["Q1"], values: [1] }]);
  const image = calls.find(([, n]) => n === "addImage")[2];
  assert.equal(image.path, ASSETS.figures["job-queue"].path);
  const tableOp = spec.slides[1].ops.find((o) => o.op === "table");
  const tableCall = calls.find(([, n]) => n === "addTable");
  assert.deepEqual(tableCall[3], tableOp.options);
  assert.notEqual(tableCall[3], tableOp.options, "the library changes what it is handed, so it is handed a copy");
  assert.notEqual(tableCall[2], tableOp.rows);
  assert.notEqual(calls[4][2], spec.masters[0]);
  assert.throws(() => applySpec(record("pres"), { ...spec, slides: [{ master: "x", ops: [{ op: "shape" }] }] }), /an op this builder does not know: "shape"/);
});

test("write.mjs main needs a spec and an out file, and says so without loading the library", async () => {
  let said = "";
  assert.equal(await writeMain([], { out: (s) => { said += s; } }), 2);
  assert.deepEqual(JSON.parse(said), { ok: false, error: "usage: node write.mjs <spec.json> <out.pptx>" });
});

test("the look: a token role resolves from the pin, and falls back to the kit with a note", () => {
  const pin = { schema: 1, system: "acme", tokens: ["src/tokens.css"] };
  const tokenFiles = { "src/tokens.css": ":root {\n  /* --brand: #000000; */\n  --brand: #123456;\n  --ink-main: var(--brand);\n  --font-head: 'Sohne Breit', ui-sans-serif, sans-serif;\n  --soft: rgb(255 128 0);\n}" };
  const look = resolveLook({ roles: { accent: { token: "--brand" }, ink: { token: "--ink-main" }, display: { token: "--font-head" }, "accent-soft": { token: "--soft" }, bg: { token: "--missing" }, rule: "#abc" } }, { pin, tokenFiles });
  assert.equal(look.colours.accent, "123456");
  assert.equal(look.colours.ink, "123456", "var() is followed to the token it names");
  assert.equal(look.colours["accent-soft"], "FF8000");
  assert.equal(look.colours.rule, "AABBCC");
  assert.equal(look.colours.bg, KIT_COLOURS.light.bg);
  assert.equal(look.fonts.display, "Sohne Breit");
  assert.equal(look.fonts.body, KIT_FONTS.body);
  assert.ok(look.notes.some((n) => /look\.roles\.bg: the token --missing is not in the pin's token files \(src\/tokens\.css\): the kit's default is used/.test(n)));
  assert.ok(look.notes.some((n) => /LibreOffice substitutes a font it lacks, so its render can overstate or understate overflow/.test(n)));

  const unpinned = resolveLook({ roles: { accent: { token: "--brand" } }, dark: true });
  assert.equal(unpinned.colours.accent, KIT_COLOURS.dark.accent);
  assert.ok(unpinned.notes.some((n) => /names the token --brand, and the repo is not pinned to a design system: the kit's default is used/.test(n)));
  assert.equal(hexOf("#FF5A1F80"), "FF5A1F");
  assert.equal(hexOf("hsl(1 2% 3%)"), "080807", "hsl is read: design systems write it");
  assert.equal(hexOf("hsl(210 100% 50%)"), "0080FF");
  assert.equal(hexOf("oklch(0.62 0.17 255)"), null, "a colour space this cannot convert is not guessed at");
  assert.equal(familyOf("system-ui, sans-serif"), null);
});

test("the look merge: a candidate's keys win and its roles join the deck's, with nothing shared and nothing inherited", () => {
  const base = { roles: { accent: "#111111", ink: "#222222" }, scale: 1, titleSlide: "left" };
  const over = { roles: { accent: "#cc6600", display: "Georgia, serif" }, titleSlide: "band" };
  const merged = mergeLook(base, over);
  assert.deepEqual(merged, { roles: { accent: "#cc6600", ink: "#222222", display: "Georgia, serif" }, scale: 1, titleSlide: "band" });
  assert.deepEqual(base.roles, { accent: "#111111", ink: "#222222" }, "the deck's own look is not changed");
  assert.notEqual(merged.roles, base.roles);
  assert.deepEqual(mergeLook(base, null), base);
  assert.deepEqual(mergeLook(undefined, over), over);
  assert.deepEqual(mergeLook("nope", { dark: true }), { dark: true, roles: {} });
  assert.deepEqual(mergeLook({ roles: "nope" }, { roles: null }), { roles: {} });
});

test("a .pptx centres a title slide when the look says nothing, and both targets honour a titleSlide that is set", () => {
  assert.equal(resolveLook({}).titleSlide, "center");
  // The web deck's title slide is its family's own composition until the look sets one; then the stylesheet sets it as asked.
  const css = fs.readFileSync(path.join(DOCS, "kit", "deck", "deck.css"), "utf8");
  for (const set of ["center", "left", "band"]) assert.match(css, new RegExp(`\\[data-pt-title-slide="${set}"\\]`), `the stylesheet sets a ${set} title slide`);
  const title = (look) => planPptx({ aspect: "16:9", slides: [{ id: "t", treatment: "title", title: "Pricing moves to usage this quarter" }] }, null, resolveLook(look)).masters[0].objects.find((o) => o.placeholder).placeholder.options;
  assert.deepEqual([title({}).align, title({}).valign], ["center", "middle"]);
  assert.deepEqual([title({ titleSlide: "left" }).align, title({ titleSlide: "left" }).valign], ["left", "bottom"]);
  assert.equal(title({ titleSlide: "band" }).align, "left");
});

test("what a look sets in kind is the web deck's: a .pptx build says which keys it does not draw, and what its fonts are", () => {
  const notes = resolveLook({ family: "leaderboard", ground: "bands", titling: "small", mark: "bar" }).notes;
  assert.ok(notes.some((n) => /look\.family, look\.ground, look\.titling and look\.mark are drawn by the web deck only: a \.pptx keeps its own layouts, in the look's colours and fonts/.test(n)), notes.join("\n"));
  assert.ok(!resolveLook({}).notes.some((n) => /drawn by the web deck only: a \.pptx keeps its own layouts/.test(n)), "said only when a look sets one");
  assert.ok(resolveLook({ mark: "rule" }).notes.some((n) => /^look\.mark is drawn by the web deck only/.test(n)), "one key is named alone");
  assert.ok(resolveLook({}).notes.some((n) => /the kit's own faces \(Manrope, DM Mono\) are the web deck's: a file cannot carry them/.test(n)), "the default fonts are said, since the web deck's are not what the file names");
  assert.ok(!resolveLook({ roles: { display: "Georgia, serif", body: "Georgia, serif", mono: "Menlo, monospace" } }).notes.some((n) => /the kit's own faces/.test(n)));
});

test("look.shape is the web deck's: a .pptx build says so, and says nothing of the default", () => {
  assert.ok(resolveLook({ shape: "round" }).notes.some((n) => /look\.shape is "round": corners are drawn by the web deck only, and a \.pptx has square ones/.test(n)));
  for (const look of [{}, { shape: "square" }]) assert.ok(!resolveLook(look).notes.some((n) => /look\.shape/.test(n)));
});

test("a dark deck takes a token's dark declaration when the token file has one, and a light deck never does", () => {
  const pin = { schema: 1, system: "acme", tokens: ["src/tokens.css"] };
  const css = [
    "@media (prefers-color-scheme: dark) { :root { --bg: #101010; --edge: #333333; } }",
    ":root { --bg: #ffffff; --ink: #111111; --brand: #0055ff; }",
    "[data-theme=\"dark\"] { --ink: #eeeeee; }",
    ".dark .card { --card: #202020; }",
  ].join("\n");
  const roles = { bg: { token: "--bg" }, ink: { token: "--ink" }, accent: { token: "--brand" }, rule: { token: "--edge" } };
  const light = resolveLook({ roles }, { pin, tokenFiles: { "src/tokens.css": css } });
  assert.deepEqual([light.colours.bg, light.colours.ink, light.colours.accent], ["FFFFFF", "111111", "0055FF"], "the dark block coming first in the file does not make it the light value");
  assert.equal(light.colours.rule, KIT_COLOURS.light.rule, "a token declared only for dark is not a light deck's");
  assert.ok(light.notes.some((n) => /look\.roles\.rule: the token --edge is not in the pin's token files/.test(n)));
  const dark = resolveLook({ roles, dark: true }, { pin, tokenFiles: { "src/tokens.css": css } });
  assert.deepEqual([dark.colours.bg, dark.colours.ink, dark.colours.rule], ["101010", "EEEEEE", "333333"]);
  assert.equal(dark.colours.accent, "0055FF", "a token with no dark declaration keeps its one value");
  assert.deepEqual(tokensIn({ a: css }), { "--bg": "#ffffff", "--ink": "#111111", "--brand": "#0055ff" });
  assert.deepEqual(tokensIn({ a: css }, { dark: true }), { "--bg": "#101010", "--edge": "#333333", "--ink": "#eeeeee", "--brand": "#0055ff", "--card": "#202020" });
});

test("a figure held at a beat takes that beat's still when there is one, and the hero with a note when there is not", () => {
  const deck = (block) => ({ aspect: "16:9", slides: [{ id: "flow", treatment: "figure", title: "Each order flows through the queue once", blocks: [{ kind: "figure", name: "job-queue", ...block }] }] });
  const hero = ASSETS.figures["job-queue"], wait = { path: "/repo/docs/figures/job-queue.wait.light.png", width: 1600, height: 900 };
  const image = (spec) => spec.slides[0].ops.find((o) => o.op === "image");
  const held = planPptx(deck({ beat: "wait" }), null, LOOK, { figures: ASSETS.figures, figureBeats: { "job-queue.wait": wait } });
  assert.equal(image(held).path, wait.path);
  assert.deepEqual(held.problems, []);
  const stepped = planPptx(deck({ beats: ["arrive", "wait"] }), null, LOOK, { figures: ASSETS.figures, figureBeats: { "job-queue.wait": wait } });
  assert.equal(image(stepped).path, wait.path, "a slide written fully built shows the last beat it steps to");
  const fallback = planPptx(deck({ beat: "drain", at: 0.5 }), null, LOOK, { figures: ASSETS.figures, figureBeats: { "job-queue.wait": wait } });
  assert.equal(image(fallback).path, hero.path);
  assert.deepEqual(fallback.problems.map((p) => [p.code, p.message]), [[FINDINGS.FIGURE_BEAT, "slide 'flow': figure 'job-queue' is held at the beat 'drain' on the web and no still of that beat was found (job-queue.drain.light.png in the stills folder): the .pptx shows the figure's hero still"]]);
  assert.ok(!BLOCKING.includes(FINDINGS.FIGURE_BEAT), "a note: the file is still written");
  const moment = planPptx(deck({ at: 0.5 }), null, LOOK, { figures: ASSETS.figures });
  assert.match(moment.problems[0].message, /is held at a point of its own on the web \(at 0\.5\), and a still is named by its beat: the \.pptx shows the figure's hero still/);
  assert.deepEqual(planPptx(deck({}), null, LOOK, { figures: ASSETS.figures }).problems, [], "a figure that plays its loop is its hero still, and nothing needs saying");
});

test("a chart value below 0 stops the build, and an image whose size cannot be read is placed in its cell with a note", () => {
  const spec = planPptx({ aspect: "16:9", slides: [
    { id: "fall", treatment: "chart", title: "Churn fell after the price change", blocks: [{ kind: "chart", categories: ["Q1", "Q2"], series: [{ name: "Change", values: [2, -1] }] }] },
    { id: "shot", treatment: "figure", title: "The dashboard shows the new tiers plainly", blocks: [{ kind: "image", src: "media/dash.webp" }] },
  ] }, null, LOOK, { images: { "media/dash.webp": { path: "/repo/media/dash.webp" } } });
  const negative = spec.problems.find((p) => p.code === FINDINGS.CHART_NEGATIVE);
  assert.match(negative.message, /slide 'fall': series 'Change' holds -1: a value below 0 is drawn by neither target/);
  assert.ok(BLOCKING.includes(FINDINGS.CHART_NEGATIVE));
  assert.equal(spec.slides[0].ops.some((o) => o.op === "chart"), false);
  const unsized = spec.problems.find((p) => p.code === FINDINGS.IMAGE_SIZE);
  assert.match(unsized.message, /slide 'shot': the size of 'media\/dash\.webp' could not be read \(PNG, JPEG and GIF are\): it fills its cell and may be stretched/);
  assert.ok(!BLOCKING.includes(FINDINGS.IMAGE_SIZE));
  const placed = spec.slides[1].ops.find((o) => o.op === "image").options;
  assert.ok(placed.w > 0 && placed.h > 0);
});

test("a figure or an image named like a property every object has is missing, not found on the prototype", () => {
  const spec = planPptx({ aspect: "toString", slides: [
    { id: "a", treatment: "constructor", title: "A slide whose treatment is no treatment", blocks: [{ kind: "figure", name: "constructor" }, { kind: "image", src: "toString" }, { kind: "valueOf" }] },
  ] }, null, LOOK, {});
  assert.deepEqual(spec.problems.map((p) => p.code).sort(), [FINDINGS.FIGURE_STILL, FINDINGS.IMAGE].sort());
  assert.equal(spec.layout.name, "PT_16x9");
  assert.equal(resolveLook({ titleSlide: "constructor", roles: { constructor: "#111111" } }).colours.bg, KIT_COLOURS.light.bg);
});

// ---- the read-back, against a file the pinned library really wrote ----
const REAL = path.join(REPO, "scripts", "test-hooks", "fixtures", "deck", "pptxgenjs-4.0.1.pptx");
/** The deck the fixture was written from, by pptx/write.mjs and pptxgenjs 4.0.1 (the README beside it has the command). */
const realDeck = () => JSON.parse(fs.readFileSync(path.join(path.dirname(REAL), "deck.json"), "utf8"));

test("the read-back finds a real file's slides, text, native table and chart, and notes", () => {
  const size = fs.statSync(REAL).size;
  assert.ok(size > 10000 && size < 256 * 1024, `a small real file: ${size} bytes`);
  const archive = readZip(fs.readFileSync(REAL));
  assert.ok(archive.has("ppt/presentation.xml") && archive.has("[Content_Types].xml"));
  const pinned = JSON.parse(fs.readFileSync(path.join(DOCS, "pptx", "package.json"), "utf8")).dependencies.pptxgenjs;
  assert.equal(path.basename(REAL), `pptxgenjs-${pinned}.pptx`, "the fixture is of the version the plugin pins: write it again when the pin moves");
  const deck = realDeck();
  const dump = dumpPptx(archive);
  assert.deepEqual(dump.slides.map((s) => s.title), deck.slides.map((s) => s.title), "every slide, in the deck's order, by its title placeholder");
  const [title, points, table, chart] = dump.slides;
  assert.deepEqual(title.texts.map((p) => p.text), ["A short pre-read for the board"]);
  assert.deepEqual(points.texts, [{ bullet: true, text: "Costs follow usage" }, { bullet: true, text: "Small teams pay less" }, { bullet: true, text: "Churn fell in the pilot & stayed down" }], "bullets are bullet paragraphs, and an ampersand comes back as one");
  assert.deepEqual(table.tables, [[["Tier", "Price"], ["Starter", "0"], ["Team", "12"]]]);
  assert.equal(chart.charts.length, 1);
  assert.deepEqual([chart.charts[0].type, chart.charts[0].series], ["bar", ["Orders", "Refunds"]]);
  assert.ok(archive.has(chart.charts[0].part), "the chart's own part is in the file");
  assert.deepEqual(dump.slides.map((s) => s.notes), deck.slides.map((s) => s.notes.said), "each slide's notes are what is said with it, and nothing else");
  assert.deepEqual([dump.tableParts, dump.chartParts], [1, 1]);
  assert.ok(dump.slides.every((s) => !s.texts.some((p) => /^\d+$/.test(p.text))), "the slide number is not the slide's text");
  const result = checkDump(deck, dump);
  assert.deepEqual(result.findings, []);
  assert.equal(result.pass, pptxPass(4, 1, 1));
  assert.match(dumpMarkdown(dump), /## Slide 3: The new tiers cost less for most teams\n\n\nTable 1:\n\n\| Tier \| Price \|/);
});

test("the read-back of a real file notices what is not there: a table block the file holds no table for", () => {
  const deck = realDeck();
  deck.slides[1].blocks.push({ kind: "table", columns: ["A"], rows: [["1"]] });
  deck.slides[3].notes.said = "Something nobody wrote into the file.";
  const result = checkDump(deck, dumpPptx(readZip(fs.readFileSync(REAL))));
  assert.deepEqual(result.findings.map((f) => f.code).sort(), [FINDINGS.NOTES, FINDINGS.TABLE].sort());
});

test("deck pptx without the builder installed exits 2 with the setup hint", async (t) => {
  const { dir } = tempRepo(t, "pptx-repo-");
  const home = tempDir(t, "pptx-home-");
  writeDeck(dir, everyTreatment());
  let err = "";
  const ctx = makeContext({ cwd: dir, env: { PT_HOME: home, PATH: "" }, out: () => {}, err: (s) => { err += s; } });
  assert.equal(await pptx([NAME, "--repo", dir], ctx), 2);
  assert.equal(err, "the .pptx builder is not installed: run `pt setup --pptx` to see what it downloads, then `pt setup --pptx --yes` only on the person's yes\n");
  fs.mkdirSync(pptxLayout(home).dir, { recursive: true });
  fs.writeFileSync(pptxLayout(home).stamp, "an-older-lockfile\n");
  err = "";
  assert.equal(await pptx([NAME, "--repo", dir], ctx), 2);
  assert.match(err, /out of date \(the plugin was updated\): run `pt setup --pptx --yes`/);
});

// ---- a small ZIP writer, for archives built in the tests ----
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files, { store = [] } = {}) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content), stored = store.includes(name);
    const body = stored ? data : zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt32LE(crc32(data), 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, n, body); centrals.push(central, n);
    offset += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

test("the ZIP reader reads deflated and stored entries, and refuses what is not a ZIP", () => {
  const archive = readZip(zip({ "a/deflated.xml": "<x>héllo</x>".repeat(50), "b/stored.bin": Buffer.from([0, 1, 2, 255]) }, { store: ["b/stored.bin"] }));
  assert.deepEqual(archive.names, ["a/deflated.xml", "b/stored.bin"]);
  assert.equal(archive.text("a/deflated.xml"), "<x>héllo</x>".repeat(50));
  assert.deepEqual([...archive.read("b/stored.bin")], [0, 1, 2, 255]);
  assert.equal(archive.has("c"), false);
  assert.throws(() => archive.read("c"), /no entry 'c' in the archive/);
  assert.throws(() => readZip(Buffer.from("not a zip at all, just words")), (e) => e instanceof ZipError && /no end of central directory record/.test(e.message));
});

// ---- a .pptx in the shape pptxgenjs writes, built from the parts a test names ----
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function fakePptx(slides) {
  const files = {};
  const pres = [], rels = [];
  let charts = 0;
  slides.forEach((s, i) => {
    const n = i + 1;
    rels.push(`<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/>`);
    pres.push(`<p:sldId id="${255 + n}" r:id="rId${n + 1}"/>`);
    const shapes = [];
    const srels = [`<Relationship Id="rIdN" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`];
    if (s.title) shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${esc(s.title)}</a:t></a:r></a:p></p:txBody></p:sp>`);
    for (const t of s.texts ?? []) shapes.push(`<p:sp><p:txBody><a:p><a:pPr>${t.bullet ? "<a:buChar char=\"&#x2022;\"/>" : ""}</a:pPr><a:r><a:t>${esc(t.text ?? t)}</a:t></a:r></a:p></p:txBody></p:sp>`);
    shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="9" name="Slide Number Placeholder 0"/><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld type="slidenum"><a:t>${n}</a:t></a:fld></a:p></p:txBody></p:sp>`);
    for (const rows of s.tables ?? []) shapes.push(`<p:graphicFrame><a:graphic><a:graphicData><a:tbl>${rows.map((r) => `<a:tr h="1">${r.map((c) => `<a:tc><a:txBody><a:p><a:r><a:t>${esc(c)}</a:t></a:r></a:p></a:txBody></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
    for (const ch of s.charts ?? []) {
      charts++;
      srels.push(`<Relationship Id="rIdC${charts}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="/ppt/charts/chart${charts}.xml"/>`);
      shapes.push(`<p:graphicFrame><a:graphic><a:graphicData><c:chart r:id="rIdC${charts}" xmlns:c="x"/></a:graphicData></a:graphic></p:graphicFrame>`);
      files[`ppt/charts/chart${charts}.xml`] = `<c:chartSpace><c:chart><c:plotArea><c:${ch.type}Chart>${ch.series.map((name) => `<c:ser><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>${esc(name)}</c:v></c:pt></c:strCache></c:strRef></c:tx></c:ser>`).join("")}</c:${ch.type}Chart><c:valAx><c:title><a:t>axis</a:t></c:title></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
    }
    for (const alt of s.images ?? []) shapes.push(`<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture" descr="${esc(alt)}"/></p:nvPicPr></p:pic>`);
    files[`ppt/slides/slide${n}.xml`] = `<p:sld><p:cSld><p:spTree>${shapes.join("")}</p:spTree></p:cSld></p:sld>`;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = `<Relationships>${srels.join("")}</Relationships>`;
    files[`ppt/notesSlides/notesSlide${n}.xml`] = `<p:notes><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${esc(s.notes ?? "")}</a:t></a:r></a:p></p:txBody></p:sp></p:notes>`;
  });
  files["ppt/presentation.xml"] = `<p:presentation><p:sldIdLst>${pres.join("")}</p:sldIdLst></p:presentation>`;
  files["ppt/_rels/presentation.xml.rels"] = `<Relationships>${rels.join("")}</Relationships>`;
  return zip(files);
}
const small = () => ({ name: NAME, aspect: "16:9", slides: [
  { id: "t", treatment: "title", title: "Mastodon moved its pricing to usage", notes: { said: "Hello." } },
  { id: "tab", treatment: "table", title: "The new tiers cost less for most teams", blocks: [{ kind: "table", columns: ["Tier"], rows: [["Team"]] }], notes: { said: "Read the table." } },
  { id: "ch", treatment: "chart", title: "Orders grew while latency stayed flat", blocks: [{ kind: "chart", categories: ["Q1"], series: [{ name: "Orders", values: [1] }] }] },
] });
const smallFile = (edit = (s) => s) => fakePptx(edit([
  { title: "Mastodon moved its pricing to usage", texts: ["Toots and todos are different words: Mastodon"], notes: "Hello." },
  { title: "The new tiers cost less for most teams", tables: [[["Tier"], ["Team"]]], notes: "Read the table." },
  { title: "Orders grew while latency stayed flat", texts: [{ text: "Orders up", bullet: true }], charts: [{ type: "bar", series: ["Orders"] }], images: ["a chart"] },
]));

test("the read-back: each slide's text, tables, charts and notes, in order, without the slide number", () => {
  const dump = dumpPptx(readZip(smallFile()));
  assert.deepEqual(dump.slides.map((s) => s.title), ["Mastodon moved its pricing to usage", "The new tiers cost less for most teams", "Orders grew while latency stayed flat"]);
  assert.deepEqual(dump.slides[0].texts, [{ bullet: false, text: "Toots and todos are different words: Mastodon" }], "the slide number is left out");
  assert.deepEqual(dump.slides[1].tables, [[["Tier"], ["Team"]]]);
  assert.deepEqual(dump.slides[2].charts, [{ part: "ppt/charts/chart1.xml", type: "bar", title: "", series: ["Orders"] }], "an axis title is not the chart's title");
  assert.deepEqual(dump.slides.map((s) => s.notes), ["Hello.", "Read the table.", ""]);
  assert.equal(dump.tableParts, 1);
  assert.equal(dump.chartParts, 1);
  const md = dumpMarkdown(dump);
  assert.match(md, /## Slide 2: The new tiers cost less for most teams\n\n\nTable 1:\n\n\| Tier \|\n\|---\|\n\| Team \|/);
  assert.match(md, /- Orders up\n\nChart 1 \(bar\); series: Orders\n\nImage: a chart\n\nNotes:\n\(none\)/);
});

test("the checks: Mastodon passes, TODO fails, a table with no native table fails, and the pass sentence is exact", () => {
  // "todos" is a word of its own; the scan has no business with it either.
  const pass = checkDump(small(), dumpPptx(readZip(smallFile())));
  assert.deepEqual(pass.findings, []);
  assert.equal(pass.pass, "ok: 3 slides, their text and notes, 1 native table, 1 native chart, no placeholder text. Nobody has looked at a slide: run `deck render`.");
  assert.equal(pptxPass(12, 2, 3), "ok: 12 slides, their text and notes, 2 native tables, 3 native charts, no placeholder text. Nobody has looked at a slide: run `deck render`.");
  for (const word of ["TODO", "tbd", "Lorem ipsum dolor", "xxx", "Click to add title"]) assert.match(word, PLACEHOLDER, word);
  for (const word of ["Mastodon", "todos", "Ipswich", "xx", "clicked to add"]) assert.doesNotMatch(word, PLACEHOLDER, word);

  const todo = checkDump(small(), dumpPptx(readZip(smallFile((s) => { s[0].texts = ["TODO: the real number"]; return s; }))));
  assert.deepEqual(todo.findings.map((f) => f.code), [FINDINGS.PLACEHOLDER]);
  assert.equal(todo.findings[0].message, "slide 't': placeholder text \"TODO\" in \"TODO: the real number\"");
  assert.equal(todo.pass, null);

  const pictured = checkDump(small(), dumpPptx(readZip(smallFile((s) => { delete s[1].tables; s[1].images = ["the table as a picture"]; return s; }))));
  assert.deepEqual(pictured.findings.map((f) => [f.code, f.message]), [[FINDINGS.TABLE, "slide 'tab': 1 table block and 0 native tables in the file"]]);
  const noChart = checkDump(small(), dumpPptx(readZip(smallFile((s) => { delete s[2].charts; return s; }))));
  assert.deepEqual(noChart.findings.map((f) => f.code), [FINDINGS.CHART]);

  const off = checkDump(small(), dumpPptx(readZip(smallFile((s) => { s[1].notes = ""; [s[0], s[2]] = [s[2], s[0]]; return s.slice(0, 3); }))));
  assert.deepEqual(off.findings.map((f) => f.code).sort(), [FINDINGS.CHART, FINDINGS.NOTES, FINDINGS.NOTES, FINDINGS.ORDER, FINDINGS.ORDER].sort());
  const short = checkDump(small(), dumpPptx(readZip(smallFile((s) => s.slice(0, 2)))));
  assert.equal(short.findings[0].message, "the file has 2 slides and the deck 3");
  assert.deepEqual(checkDump(small(), dumpPptx(readZip(smallFile((s) => s.map((x) => ({ ...x, title: undefined }))))), { titles: false }).findings, [], "a file built without titles is not held to them");
});

// ---- the command, with the builder stood in for ----
function writeDeck(dir, deck) {
  const folder = path.join(dir, ".agents", "narrative", NAME);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "plan.json"), JSON.stringify({ schema: 1, name: NAME, title: "Q3 pricing" }));
  fs.writeFileSync(path.join(folder, "deck.json"), JSON.stringify(deck));
}
/** A home where the builder counts as installed: the stamp of the plugin's own lockfile. */
function installedHome(t) {
  const home = tempDir(t, "pptx-home-");
  fs.mkdirSync(pptxLayout(home).dir, { recursive: true });
  fs.writeFileSync(pptxLayout(home).stamp, lockHash(path.join(DOCS, "pptx", "package-lock.json")) + "\n");
  return home;
}
/** A stand-in for running write.mjs: reads the spec it is given and writes a file in pptxgenjs's shape from it. */
const fakeBuilder = (calls, edit = (s) => s) => async (args, options) => {
  calls.push({ args, cwd: options.cwd });
  const [, specFile, outFile] = args;
  const spec = JSON.parse(fs.readFileSync(specFile, "utf8"));
  const slides = spec.slides.map((s) => ({
    title: s.ops.find((o) => o.options?.placeholder === "title")?.text,
    texts: s.ops.filter((o) => o.op === "text" && !o.options?.placeholder).map((o) => (Array.isArray(o.text) ? o.text.map((r) => r.text).join(" ") : o.text))
      .concat(s.ops.filter((o) => o.op === "points").flatMap((o) => o.runs.map((r) => ({ text: r.text, bullet: true })))),
    tables: s.ops.filter((o) => o.op === "table").map((o) => o.rows.map((r) => r.map((c) => c.text))),
    charts: s.ops.filter((o) => o.op === "chart").map((o) => ({ type: o.type, series: o.data.map((d) => d.name) })),
    images: s.ops.filter((o) => o.op === "image").map((o) => o.options.altText),
    notes: s.ops.find((o) => o.op === "notes")?.text ?? "",
  }));
  fs.writeFileSync(outFile, fakePptx(edit(slides)));
  return { status: 0, stdout: JSON.stringify({ ok: true, file: outFile }) + "\n", stderr: "" };
};

test("deck pptx writes the file, text.md and checks.pptx.json, and prints the pass sentence", async (t) => {
  const { dir } = tempRepo(t, "pptx-repo-");
  const repo = fs.realpathSync(dir);
  const home = installedHome(t);
  for (const [rel, w, h] of [["docs/figures/job-queue.light.png", 1600, 900], ["media/demo.png", 1280, 720], ["media/dash.png", 800, 1000]]) {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), PNG(w, h));
  }
  writeDeck(repo, everyTreatment());
  const calls = [];
  let out = "";
  const ctx = { ...makeContext({ cwd: repo, env: { PT_HOME: home, PATH: "" }, out: (s) => { out += s; }, err: (s) => { out += s; } }), node: fakeBuilder(calls) };
  assert.equal(await pptx([NAME, "--repo", repo], ctx), 0, out);
  const file = path.join(repo, ".agents", "narrative", NAME, "out", `${NAME}.pptx`);
  assert.ok(fs.existsSync(file));
  assert.deepEqual(calls[0].args.slice(0, 1), [pptxLayout(home).write], "the builder runs from the data folder's copy");
  assert.equal(calls[0].cwd, pptxLayout(home).dir);
  for (const f of ["package.json", "package-lock.json", "write.mjs"]) assert.ok(fs.existsSync(path.join(pptxLayout(home).dir, f)), `${f} is brought level before a build`);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], `wrote .agents/narrative/${NAME}/out/${NAME}.pptx`);
  assert.ok(lines.includes("ok: 17 slides, their text and notes, 1 native table, 3 native charts, no placeholder text. Nobody has looked at a slide: run `deck render`."), out);
  assert.ok(lines.some((l) => /^note: look: fonts named in the file: Arial, Courier New\. LibreOffice substitutes/.test(l)));
  const scratch = path.join(repo, ".agents", "picture-this", "drafts", "decks", NAME);
  assert.match(fs.readFileSync(path.join(scratch, "text.md"), "utf8"), /## Slide 8: The new tiers cost less for most teams/);
  const readChecks = (file = "checks.pptx.json") => JSON.parse(fs.readFileSync(path.join(scratch, file), "utf8"));
  const checks = readChecks();
  assert.equal(checks.ok, true);
  assert.equal(checks.visualCheck, "not run", "the checks never say a slide was looked at");
  assert.equal(checks.tables, 1);
  assert.equal(checks.charts, 3);
  assert.equal(fs.existsSync(path.join(scratch, "checks.json")), false, "deck shots and deck pptx each write checks of their own name");
  assert.match(out, /text\.md and checks\.pptx\.json are in \.agents\/picture-this\/drafts\/decks\/q3-pricing\//);
  const deliverableText = fs.readFileSync(path.join(scratch, "text.md"), "utf8");

  // A check that finds something: the file is still written, and the message says so.
  out = "";
  const bad = { ...ctx, node: fakeBuilder([], (slides) => { slides[2].texts = ["TBD"]; return slides; }) };
  assert.equal(await pptx([NAME, "--repo", repo, "--no-titles"], bad), 1);
  assert.ok(fs.existsSync(path.join(scratch, `${NAME}.no-titles.pptx`)), "--no-titles goes to the scratch folder, not over the deliverable");
  assert.match(out, /error: placeholder-text: slide 'claim': placeholder text "TBD" in "TBD"/);
  assert.match(out, /1 finding: the file was written all the same; fix the deck and build again\./);
  // The titles-off build has a text dump and checks of its own: the deliverable's still say what they said.
  assert.equal(readChecks("checks.pptx.no-titles.json").ok, false);
  assert.equal(readChecks("checks.pptx.no-titles.json").titles, false);
  assert.doesNotMatch(fs.readFileSync(path.join(scratch, "text.no-titles.md"), "utf8"), /## Slide 8: The new tiers/);
  assert.deepEqual(readChecks(), checks, "the deliverable's checks were not replaced");
  assert.equal(fs.readFileSync(path.join(scratch, "text.md"), "utf8"), deliverableText);

  // A candidate look is built to scratch, never over the deliverable.
  fs.mkdirSync(path.join(scratch, "looks"), { recursive: true });
  fs.writeFileSync(path.join(scratch, "looks", "warm.json"), JSON.stringify({ roles: { accent: "#cc6600" }, titleSlide: "band" }));
  const before = fs.readFileSync(file);
  out = "";
  const lookCalls = [];
  assert.equal(await pptx([NAME, "--repo", repo, "--look", "warm"], { ...ctx, node: fakeBuilder(lookCalls) }), 0, out);
  assert.equal(lookCalls[0].args[2], path.join(scratch, "looks", "warm.pptx"));
  assert.match(out, /^wrote \.agents\/picture-this\/drafts\/decks\/q3-pricing\/looks\/warm\.pptx$/m);
  assert.ok(fs.readFileSync(file).equals(before), "the deliverable is as it was");
  assert.equal(readChecks("checks.pptx.warm.json").look, "warm");
  assert.equal(JSON.parse(fs.readFileSync(path.join(scratch, "pptx-spec.warm.json"), "utf8")).masters[0].objects[0].rect.fill.color, "CC6600", "the look's accent, on the band its title slide asks for");
  assert.deepEqual(readChecks(), checks);
  assert.equal(await pptx([NAME, "--repo", repo, "--look", "warm", "--no-titles"], { ...ctx, node: fakeBuilder(lookCalls) }), 0);
  assert.equal(lookCalls[1].args[2], path.join(scratch, "looks", "warm.no-titles.pptx"));
  await assert.rejects(pptx([NAME, "--repo", repo, "--look", "cold"], ctx), (e) => e.code === 2 && /no look 'cold'/.test(e.message));

  // A still the deck needs and nobody took: nothing is written.
  fs.rmSync(path.join(repo, "docs/figures/job-queue.light.png"));
  fs.rmSync(file);
  out = "";
  assert.equal(await pptx([NAME, "--repo", repo], ctx), 1);
  assert.match(out, /error: figure-still-missing: slide 'flow': figure 'job-queue' has no still to place: take it with pt still job-queue, then build again\nnothing written: 1 slide would be missing what it shows/);
  assert.equal(fs.existsSync(file), false);
});

test("findSoffice looks in PT_SOFFICE, PATH, the macOS bundle, then the Windows program folders", () => {
  const at = (files, onPath = {}) => ({ exists: (p) => files.includes(p), onPath: (n) => onPath[n] ?? null, home: "/home-of-someone" });
  assert.deepEqual(findSoffice({ env: { PT_SOFFICE: "/opt/lo/soffice" }, platform: "linux", ...at(["/opt/lo/soffice"], { soffice: "/usr/bin/soffice" }) }).path, "/opt/lo/soffice", "PT_SOFFICE wins");
  assert.equal(findSoffice({ env: { PT_SOFFICE: "/nowhere" }, platform: "linux", ...at([], { soffice: "/usr/bin/soffice" }) }).path, "/usr/bin/soffice", "a PT_SOFFICE that is not there falls through");
  assert.equal(findSoffice({ env: {}, platform: "linux", ...at([], { libreoffice: "/usr/bin/libreoffice" }) }).path, "/usr/bin/libreoffice");
  const mac = findSoffice({ env: {}, platform: "darwin", ...at(["/Applications/LibreOffice.app/Contents/MacOS/soffice"]) });
  assert.deepEqual([mac.path, mac.via], ["/Applications/LibreOffice.app/Contents/MacOS/soffice", "the LibreOffice application bundle"]);
  assert.equal(findSoffice({ env: {}, platform: "darwin", ...at(["/home-of-someone/Applications/LibreOffice.app/Contents/MacOS/soffice"]) }).path, "/home-of-someone/Applications/LibreOffice.app/Contents/MacOS/soffice");
  assert.equal(findSoffice({ env: { ProgramFiles: "D:\\Apps" }, platform: "win32", ...at(["D:\\Apps\\LibreOffice\\program\\soffice.exe"]) }).path, "D:\\Apps\\LibreOffice\\program\\soffice.exe");
  assert.equal(findSoffice({ env: {}, platform: "win32", ...at(["C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe"]) }).path, "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe");
  const none = findSoffice({ env: {}, platform: "darwin", ...at([]) });
  assert.equal(none.path, null);
  assert.deepEqual(none.looked.slice(0, 2), ["soffice on PATH", "libreoffice on PATH"]);
  assert.equal(findSoffice({ env: {}, platform: "linux", ...at(["/Applications/LibreOffice.app/Contents/MacOS/soffice"]) }).path, null, "the bundle is only looked for on macOS");
  const args = sofficeArgs("/d/x.pptx", "/d/render", "/tmp/p f");
  // on Windows a POSIX path takes the drive it runs on, so the URL is built the way the code builds it
  assert.deepEqual(args, ["--headless", "--norestore", "--nolockcheck", `-env:UserInstallation=${pathToFileURL("/tmp/p f").href}`, "--convert-to", "pdf", "--outdir", "/d/render", "/d/x.pptx"]);
  assert.equal(pdfPages(Buffer.from("<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type /Page>>")), 2);
});

/** A whole PDF file of `n` empty pages: a header, a catalog, a page tree, the pages, a cross-reference table and a trailer. */
function pdfFile(n, { tight = false, nested = false } = {}) {
  const t = tight ? "/Type/" : "/Type /";
  const objects = [`<< ${t}Catalog /Pages 2 0 R >>`];
  if (nested) {
    // A page tree two deep: the root counts every page, each branch its own.
    const half = Math.ceil(n / 2), kids = (from, to) => Array.from({ length: to - from }, (_, i) => `${5 + from + i} 0 R`).join(" ");
    objects.push(`<< ${t}Pages /Kids [3 0 R 4 0 R] /Count ${n} >>`, `<< ${t}Pages /Parent 2 0 R /Kids [${kids(0, half)}] /Count ${half} >>`, `<< ${t}Pages /Parent 2 0 R /Kids [${kids(half, n)}] /Count ${n - half} >>`);
    for (let i = 0; i < n; i++) objects.push(`<< ${t}Page /Parent ${i < half ? 3 : 4} 0 R /MediaBox [0 0 960 540] >>`);
  } else {
    objects.push(`<< ${t}Pages /Kids [${Array.from({ length: n }, (_, i) => `${3 + i} 0 R`).join(" ")}] /Count ${n} >>`);
    for (let i = 0; i < n; i++) objects.push(`<< ${t}Page /Parent 2 0 R /MediaBox [0 0 960 540] >>`);
  }
  let body = "%PDF-1.6\n%\u00e2\u00e3\u00cf\u00d3\n";
  const offsets = [];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(body, "latin1")); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

test("the page count of a whole PDF file: spaced or tight names, a flat or a nested page tree, and pages held in a stream", () => {
  for (const n of [1, 3, 17]) {
    assert.equal(pdfPages(pdfFile(n)), n, `${n} pages`);
    assert.equal(pdfPages(pdfFile(n, { tight: true })), n, `${n} pages, /Type/Page written tight as LibreOffice writes it`);
  }
  assert.equal(pdfPages(pdfFile(6, { nested: true })), 6, "a branch of the page tree is not a page, and its count is not the deck's");
  // A file whose page objects sit in a compressed object stream shows none of them: the root's count is what is left to read.
  const packed = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n5 0 obj\n<< /Type /ObjStm /N 2 >>\nstream\n....\nendstream\nendobj\n%%EOF\n", "latin1");
  assert.equal(pdfPages(packed), 2);
  assert.equal(pdfPages(Buffer.from("not a pdf")), 0);
});

test("a tool that runs past its time is stopped with every process it started", { skip: process.platform === "win32" ? "process groups are POSIX; Windows takes the taskkill path, which needs a Windows machine to run" : false }, async (t) => {
  const dir = tempDir(t, "run-tool-");
  const pidFile = path.join(dir, "child.pid");
  // A parent that starts a child of its own and then waits: soffice starts soffice.bin the same way.
  const script = `const { spawn } = require("node:child_process"); const c = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); setInterval(() => {}, 1000);`;
  const ran = await runTool(process.execPath, ["-e", script], { cwd: dir, timeoutMs: 1500 });
  assert.equal(ran.timedOut, true);
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  assert.ok(pid > 0);
  // Give the signal a moment to land, then ask whether the grandchild is still there.
  let alive = true;
  for (let i = 0; i < 40 && alive; i++) {
    try { process.kill(pid, 0); spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 50)"]); } catch { alive = false; }
  }
  if (alive) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  assert.equal(alive, false, "the process the tool started is not left running");
  const quick = await runTool(process.execPath, ["-e", "process.stdout.write('done')"], { cwd: dir, timeoutMs: 20000 });
  assert.deepEqual([quick.status, quick.stdout, quick.timedOut], [0, "done", false]);
});

// ---- render, with soffice and pdftoppm stood in for ----
function renderWorld(t, slides = 3) {
  const { dir } = tempRepo(t, "render-repo-");
  const repo = fs.realpathSync(dir);
  writeDeck(repo, { ...small(), slides: small().slides.slice(0, slides) });
  const file = path.join(repo, ".agents", "narrative", NAME, "out", `${NAME}.pptx`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "pptx");
  const calls = [];
  let out = "";
  const pdfOf = (pages) => Buffer.from(`%PDF-1.6 << /Type /Pages >> ${"<< /Type /Page >> ".repeat(pages)}`);
  const ctx = (pages, { soffice = "/x/soffice", pdftoppm = "/x/pdftoppm", officeStatus = 0, images = pages } = {}) => ({
    ...makeContext({ cwd: repo, env: { PATH: "" }, out: (s) => { out += s; }, err: (s) => { out += s; } }),
    findSoffice: () => ({ path: soffice, via: "test", looked: ["soffice on PATH", "libreoffice on PATH"] }),
    findPdftoppm: () => pdftoppm,
    run: async (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd, timeoutMs: options.timeoutMs });
      if (command === soffice && officeStatus === 0 && pages > 0) fs.writeFileSync(path.join(args[args.indexOf("--outdir") + 1], `${NAME}.pdf`), pdfOf(pages));
      if (command === pdftoppm) for (let i = 1; i <= images; i++) fs.writeFileSync(`${args.at(-1)}-${String(i).padStart(String(images).length, "0")}.png`, "png");
      return { status: command === soffice ? officeStatus : 0, stdout: "", stderr: officeStatus ? "soffice: cannot open" : "", timedOut: false };
    },
  });
  const scratch = path.join(repo, ".agents", "picture-this", "drafts", "decks", NAME);
  return { repo, file, calls, ctx, scratch, said: () => { const s = out; out = ""; return s; }, render: path.join(scratch, "render"), checks: (name = "checks.pptx.json") => JSON.parse(fs.readFileSync(path.join(scratch, name), "utf8")) };
}

test("render, outcome 1: page images, numbered as the slides are", async (t) => {
  const w = renderWorld(t);
  assert.equal(await render([NAME, "--repo", w.repo, "--dpi", "120"], w.ctx(3)), 0);
  assert.equal(w.said(), `${RENDER_SAYS.images(`.agents/picture-this/drafts/decks/${NAME}/render`, 3, `.agents/picture-this/drafts/decks/${NAME}/render/${NAME}.pdf`)}\n${RENDER_SAYS.fonts}\n`);
  assert.deepEqual(fs.readdirSync(w.render).sort(), ["01.png", "02.png", "03.png", `${NAME}.pdf`]);
  const [office, pages] = w.calls;
  assert.equal(office.command, "/x/soffice");
  assert.deepEqual(office.args.slice(0, 3), ["--headless", "--norestore", "--nolockcheck"]);
  assert.match(office.args[3], /^-env:UserInstallation=file:\/\//, "a private profile, so a running LibreOffice is left alone");
  assert.ok(office.timeoutMs > 0);
  assert.deepEqual(pages.args.slice(0, 3), ["-png", "-r", "120"]);
  assert.equal(await render([NAME, "--repo", w.repo, "--json"], w.ctx(3)), 0);
  const doc = JSON.parse(w.said());
  assert.equal(doc.visualCheck, VISUAL.IMAGES);
  assert.deepEqual(doc.images, [1, 2, 3].map((n) => `.agents/picture-this/drafts/decks/${NAME}/render/0${n}.png`));
  // The outcome is written down where the build's checks are, so the report can repeat it.
  assert.deepEqual(w.checks().render, { file: `.agents/narrative/${NAME}/out/${NAME}.pptx`, visualCheck: "images", pages: 3, slides: 3, missing: [] });
  assert.equal(w.checks().visualCheck, "images");
});

test("render writes its outcome into the build's own checks, and leaves another file's checks saying what they said", async (t) => {
  const w = renderWorld(t);
  const built = { target: "pptx", file: `.agents/narrative/${NAME}/out/${NAME}.pptx`, titles: true, ok: true, slides: 3, findings: [], visualCheck: "not run" };
  fs.mkdirSync(w.scratch, { recursive: true });
  fs.writeFileSync(path.join(w.scratch, "checks.pptx.json"), JSON.stringify(built));
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(3)), 0);
  assert.deepEqual(w.checks(), { ...built, visualCheck: "images", render: { file: built.file, visualCheck: "images", pages: 3, slides: 3, missing: [] } }, "the build's fields are kept, and the render's joined to them");
  w.said();
  // Another file than the one the checks are of: its render is recorded as its own, and the build's visual check is not claimed.
  const other = path.join(w.repo, "other.pptx");
  fs.writeFileSync(other, "pptx");
  fs.writeFileSync(path.join(w.scratch, "checks.pptx.json"), JSON.stringify(built));
  assert.equal(await render([NAME, "--repo", w.repo, "--file", other], w.ctx(3)), 0);
  assert.equal(w.checks().visualCheck, "not run", "the deliverable was not rendered, so its check is not said to have run");
  assert.equal(w.checks().render.file, "other.pptx");
  assert.equal(w.checks().render.visualCheck, "images");
  // A failed render is written down too.
  w.said();
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(2)), 1);
  assert.deepEqual([w.checks().visualCheck, w.checks().render.pages, w.checks().render.slides], ["failed", 2, 3]);
});

test("render takes --look and --no-titles: it reads that variant's file and writes that variant's folder and checks", async (t) => {
  const w = renderWorld(t);
  await assert.rejects(() => render([NAME, "--repo", w.repo, "--no-titles"], w.ctx(3)), (e) => e.code === 2 && /no \.pptx at .*q3-pricing\.no-titles\.pptx: build it with deck pptx q3-pricing --no-titles/.test(e.message));
  fs.mkdirSync(path.join(w.scratch, "looks"), { recursive: true });
  fs.writeFileSync(path.join(w.scratch, `${NAME}.no-titles.pptx`), "pptx");
  fs.writeFileSync(path.join(w.scratch, "looks", "warm.pptx"), "pptx");
  assert.equal(await render([NAME, "--repo", w.repo, "--no-titles"], w.ctx(3)), 0);
  assert.deepEqual(fs.readdirSync(path.join(w.scratch, "render.no-titles")).sort(), ["01.png", "02.png", "03.png", `${NAME}.pdf`]);
  assert.match(w.said(), /lay them out with deck sheet --target pptx --no-titles\./);
  assert.equal(w.checks("checks.pptx.no-titles.json").visualCheck, "images");
  assert.equal(await render([NAME, "--repo", w.repo, "--look", "warm"], w.ctx(3)), 0);
  assert.ok(fs.existsSync(path.join(w.scratch, "render.warm", "01.png")));
  assert.equal(w.checks("checks.pptx.warm.json").render.file, `.agents/picture-this/drafts/decks/${NAME}/looks/warm.pptx`);
  assert.equal(fs.existsSync(w.render), false, "neither wrote where the deck's own render goes");
  assert.equal(fs.existsSync(path.join(w.scratch, "checks.pptx.json")), false);
});

test("a private profile folder that cannot be removed does not mask what the render found", async (t) => {
  const w = renderWorld(t);
  const busy = () => { throw Object.assign(new Error("EBUSY: resource busy or locked, rmdir"), { code: "EBUSY" }); };
  assert.equal(await render([NAME, "--repo", w.repo], { ...w.ctx(3), removeProfile: busy }), 0);
  assert.match(w.said(), /^rendered 3 pages to /);
  assert.equal(await render([NAME, "--repo", w.repo], { ...w.ctx(3, { officeStatus: 1 }), removeProfile: busy }), 1);
  assert.match(w.said(), /^LibreOffice ran and wrote no PDF/);
});

test("render, outcome 2: the PDF alone, without pdftoppm, and it says what was not made", async (t) => {
  const w = renderWorld(t);
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(3, { pdftoppm: null })), 0);
  const pdf = `.agents/picture-this/drafts/decks/${NAME}/render/${NAME}.pdf`;
  assert.equal(w.said(), `rendered ${pdf} (3 pages). Page images were not made because \`pdftoppm\` is not on PATH: read the PDF page by page. Contact sheets were not made.\n${RENDER_SAYS.fonts}\n`);
  assert.equal(await render([NAME, "--repo", w.repo, "--json"], w.ctx(3, { pdftoppm: null })), 0);
  assert.deepEqual(JSON.parse(w.said()), { ok: true, visualCheck: "pdf-only", missing: ["pdftoppm"], file: `.agents/narrative/${NAME}/out/${NAME}.pptx`, pdf, pages: 3, slides: 3 });
  assert.deepEqual(w.checks().render, { file: `.agents/narrative/${NAME}/out/${NAME}.pptx`, visualCheck: "pdf-only", pages: 3, slides: 3, missing: ["pdftoppm"] });
});

test("render, outcome 3: no LibreOffice, and the visual check is reported not run", async (t) => {
  const w = renderWorld(t);
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(3, { soffice: null })), 2);
  assert.equal(w.said(), "the visual check was not run: LibreOffice (`soffice`) was not found on PATH or in its usual place. Install it or set PT_SOFFICE. The file was built and its text checks ran; nobody has looked at a slide.\n");
  assert.equal(await render([NAME, "--repo", w.repo, "--json"], w.ctx(3, { soffice: null })), 2);
  const doc = JSON.parse(w.said());
  assert.equal(doc.visualCheck, "not run");
  assert.deepEqual(doc.missing, ["soffice"]);
  assert.equal(w.calls.length, 0, "nothing was run");
  assert.equal(fs.existsSync(w.render), false);
  assert.deepEqual(w.checks().render, { file: `.agents/narrative/${NAME}/out/${NAME}.pptx`, visualCheck: "not run", pages: null, slides: 3, missing: ["soffice"] });
  assert.equal(w.checks().visualCheck, "not run");
  // A file named with --file is one nothing here built or checked: the message does not say it was.
  const other = path.join(w.repo, "someone-elses.pptx");
  fs.writeFileSync(other, "pptx");
  assert.equal(await render([NAME, "--repo", w.repo, "--file", other], w.ctx(3, { soffice: null })), 2);
  const said = w.said();
  assert.doesNotMatch(said, /was built|text checks ran/);
  assert.equal(said, "the visual check was not run: LibreOffice (`soffice`) was not found on PATH or in its usual place. Install it or set PT_SOFFICE. Nobody has looked at a slide of someone-elses.pptx.\n");
});

test("render exits 1 when LibreOffice gives nothing, or a page count that is not the deck's", async (t) => {
  const w = renderWorld(t);
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(3, { officeStatus: 1 })), 1);
  assert.equal(w.said(), `LibreOffice ran and wrote no PDF of .agents/narrative/${NAME}/out/${NAME}.pptx (exit 1): soffice: cannot open. Nobody has looked at a slide.\n`);
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(2)), 1);
  assert.equal(w.said(), `the render has 2 pages and the deck 3 slides: the pictures in .agents/picture-this/drafts/decks/${NAME}/render/ do not match the deck slide for slide. Nobody has looked at a slide.\n`);
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(4, { pdftoppm: null })), 1);
  assert.match(w.said(), /^the render has 4 pages and the deck 3 slides: /);
  await assert.rejects(() => render([NAME, "--repo", w.repo, "--file", "missing.pptx"], w.ctx(3)), (e) => e.code === 2 && /no \.pptx at missing\.pptx: build it with deck pptx q3-pricing/.test(e.message));
});

test("image sizes come from the file's header", () => {
  assert.deepEqual(imageSize(PNG(640, 480)), { width: 640, height: 480 });
  const gif = Buffer.from("GIF89a\x10\x00\x20\x00", "latin1");
  assert.deepEqual(imageSize(gif), { width: 16, height: 32 });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x02, 0x58, 0x03]);
  assert.deepEqual(imageSize(jpeg), { width: 600, height: 300 });
  assert.equal(imageSize(Buffer.from("nope")), null);
});

test("the builder's package: one exact pin, a lockfile from the public registry, its count stated, and no node_modules", () => {
  const dir = path.join(DOCS, "pptx");
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(pkg.dependencies), ["pptxgenjs"]);
  assert.match(pkg.dependencies.pptxgenjs, /^\d+\.\d+\.\d+$/, "an exact version, not a range");
  const lock = JSON.parse(fs.readFileSync(path.join(dir, "package-lock.json"), "utf8"));
  assert.equal(lock.packages["node_modules/pptxgenjs"].version, pkg.dependencies.pptxgenjs);
  for (const [name, entry] of Object.entries(lock.packages)) if (name) assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//, name);
  const d = pptxDownload(DOCS);
  assert.equal(pkg.ptInstall.packages, d.packages, "the size stated beside the count is for this lockfile");
  assert.deepEqual(d.hosts, ["registry.npmjs.org"]);
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, "plugins", "agentic-engineering", ".claude-plugin", "plugin.json"), "utf8"));
  assert.ok(manifest.network.hosts.includes("registry.npmjs.org"), "the registry is disclosed in network.hosts");
  assert.equal(fs.existsSync(path.join(dir, "node_modules")), false);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["package-lock.json", "package.json", "write.mjs"]);
  const write = fs.readFileSync(path.join(dir, "write.mjs"), "utf8");
  assert.match(write, /await import\("pptxgenjs"\)/, "the library is imported inside main only");
  assert.doesNotMatch(write, /^import .*pptxgenjs/m);
});

test("the builder's sources hold no process.exit", () => {
  const files = [
    path.join(DOCS, "pptx", "write.mjs"),
    ...["deck-pptx.mjs", "deck-look.mjs", "pptx-home.mjs", "office.mjs", "zip.mjs"].map(lib),
    path.join(DOCS, "scripts", "commands", "deck-pptx.mjs"),
    path.join(DOCS, "scripts", "commands", "setup.mjs"),
  ];
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /\bprocess\.exit\(/, f);
});

// A pinned design system gives the deck its look. The fixture is a small system that is visibly not the kit's.
const TIDE = {
  "src/styles/tokens.css": `/* tidewater */
:root {
  --tide-paper: #e9f1ee;
  --tide-ink: #0f2a3d;
  --tide-accent: #0a7d6c;
  --tide-border: #b9cdc8;
  --tide-font-sans: "Avenir Next", "Avenir", sans-serif;
  --tide-font-mono: "Menlo", monospace;
  --tide-radius: 0px;
}
[data-theme="dark"] { --tide-paper: #0b1d2a; --tide-ink: #e3efeb; }`,
};
const TIDE_PIN = { schema: 1, system: "tidewater", tokens: ["src/styles/tokens.css"] };

test("a pinned system's tokens become the deck's roles by their names, with nobody mapping them", async () => {
  const { systemLook, systemRoles, tokensIn, fontFacesIn, cssOf } = await import("../../../plugins/agentic-engineering/skills/docs/app/src/system-look.mjs");
  const look = systemLook(tokensIn(TIDE), { system: "tidewater", faces: fontFacesIn(TIDE) });
  assert.deepEqual(look.named, { bg: "--tide-paper", ink: "--tide-ink", rule: "--tide-border", accent: "--tide-accent", body: "--tide-font-sans", mono: "--tide-font-mono", radius: "--tide-radius" });
  assert.deepEqual(look.mixed, ["surface", "ink-2", "ink-3", "line", "accent-ink", "accent-soft"]);
  assert.deepEqual(look.plain, ["display"]);
  assert.deepEqual(look.missing, []);
  assert.deepEqual(look.roles.ink, { token: "--tide-ink" });
  assert.deepEqual(look.roles["ink-2"], { mix: ["ink", 0.66, "bg"] });
  assert.deepEqual(look.roles.display, { role: "body" }, "a system with one face sets its headings in it");
  assert.equal(cssOf(look.roles["ink-2"]), "color-mix(in oklab, var(--pt-deck-ink) 66%, var(--pt-deck-bg))");
  // Said, role by role, so nothing is on a fallback unseen.
  assert.match(look.notes[0], /^the deck's look is tidewater's: bg from --tide-paper, ink from --tide-ink, rule from --tide-border, accent from --tide-accent, body from --tide-font-sans, mono from --tide-font-mono, radius from --tide-radius$/);
  assert.match(look.notes[1], /^tidewater's tokens name no surface, ink-2, ink-3, line, accent-ink, accent-soft: each is mixed from the roles they do name \(bg, ink, accent\)\. Name a token in look\.roles to set one$/);
  assert.match(look.notes[2], /^tidewater's tokens name no display: display is the body role, not the kit's own\./);
  assert.match(look.notes[3], /^Avenir Next, Menlo: the pin's token files declare no @font-face for them, so the studio draws them only where this machine has the font/);
  // The house fixture of the design area: three tokens and a radius, an accent in a colour space a .pptx cannot hold.
  const house = { "styles/tokens.css": fs.readFileSync(path.join(REPO, "scripts", "test-hooks", "fixtures", "design-system", "house-ui", "styles", "tokens.css"), "utf8") };
  const ui = systemLook(tokensIn(house), { system: "house-ui" });
  assert.deepEqual(ui.named, { bg: "--house-paper", ink: "--house-ink", accent: "--house-accent", radius: "--house-radius" });
  assert.deepEqual(ui.plain, ["body", "mono", "display"]);
  assert.match(ui.notes.find((n) => /name no body/.test(n)), /body is system-ui, sans-serif, mono is ui-monospace, .*, display is the body role, not the kit's own/);

  // No house colour and no house face is reachable in what the web deck is handed.
  const roles = systemRoles(tokensIn(TIDE), { faces: fontFacesIn(TIDE) });
  for (const [role, value] of Object.entries(roles)) {
    const text = typeof value === "string" ? value : `var(${value.token})`;
    assert.doesNotMatch(text, /PT Deck|Manrope|DM Mono|#[0-9a-f]{3,8}|var\(--pt-(?!deck-)/i, `${role}: ${text}`);
  }
  for (const role of ["bg", "surface", "ink", "ink-2", "ink-3", "rule", "line", "accent", "accent-ink", "accent-soft", "display", "body", "mono"]) assert.ok(Object.hasOwn(roles, role), `the system settles ${role}`);
});

test("role names are read with the system's prefix and its category words off, and a value that is not the role's kind is not taken", async () => {
  const { systemLook } = await import("../../../plugins/agentic-engineering/skills/docs/app/src/system-look.mjs");
  // The shadcn shape: bare names, hsl parts, a muted background beside a muted foreground.
  const shadcn = systemLook({ "--background": "0 0% 100%", "--foreground": "240 10% 4%", "--muted": "240 5% 96%", "--muted-foreground": "240 4% 46%", "--primary": "262 83% 58%", "--border": "240 6% 90%", "--card": "0 0% 100%", "--radius": "0.5rem", "--font-sans": "Geist, sans-serif" });
  assert.deepEqual(shadcn.named, { bg: "--background", surface: "--card", ink: "--foreground", "ink-2": "--muted-foreground", rule: "--border", accent: "--primary", body: "--font-sans", radius: "--radius" });
  assert.equal(shadcn.roles.ink, "hsl(var(--foreground))", "three hsl parts are a colour only inside hsl()");
  assert.equal(shadcn.roles["ink-2"], "hsl(var(--muted-foreground))", "the muted foreground, never the muted background");
  const prefixed = systemLook({ "--ds-color-bg": "#fff", "--ds-color-text": "#111", "--ds-color-brand": "#06c", "--ds-font-heading": "Sohne, sans-serif", "--ds-font-body": "16px" });
  assert.deepEqual(prefixed.named, { bg: "--ds-color-bg", ink: "--ds-color-text", accent: "--ds-color-brand", display: "--ds-font-heading" }, "a length is not a font: --ds-font-body is a size here");
  // A system that names no page or no ink leaves the colours to the kit, and says so; an accent it lacks is the ink, never the kit's orange.
  const bare = systemLook({ "--x-text": "#111", "--x-gap": "8px" });
  assert.deepEqual(bare.missing, ["bg", "surface", "ink-2", "ink-3", "rule", "line", "accent-soft"]);
  assert.ok(!Object.hasOwn(bare.roles, "bg"));
  assert.deepEqual(bare.roles.accent, { role: "ink" });
  assert.match(bare.notes.find((n) => /can be made from/.test(n)), /the kit's own values are used for them\. Name a token in look\.roles to set each/);
  assert.match(systemLook({}, { system: "empty" }).notes[0], /empty's token files declare no custom property: the deck is drawn in the kit's own look/);
});

test("a .pptx in a pinned repo is written in the system's colours and names its faces, with no kit colour where the system gives one", () => {
  const look = resolveLook({}, { pin: TIDE_PIN, tokenFiles: TIDE });
  assert.deepEqual([look.colours.bg, look.colours.ink, look.colours.accent, look.colours.rule], ["E9F1EE", "0F2A3D", "0A7D6C", "B9CDC8"]);
  assert.equal(look.colours.surface, "E9F1EE", "a surface the system does not name is its page");
  assert.equal(look.colours["accent-ink"], "0A7D6C");
  for (const role of COLOUR_ROLES) assert.notEqual(look.colours[role], KIT_COLOURS.light[role], `${role} is not the kit's`);
  // A mix is computed, between the two colours it is made from.
  const part = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  for (const i of [0, 2, 4]) assert.ok(part(look.colours["ink-2"], i) > part(look.colours.ink, i) && part(look.colours["ink-2"], i) < part(look.colours.bg, i), "ink-2 lies between the ink and the page");
  assert.deepEqual(look.fonts, { display: "Avenir Next", body: "Avenir Next", mono: "Menlo" });
  assert.ok(look.notes.some((n) => /^the deck's look is tidewater's: bg from --tide-paper/.test(n)));
  assert.ok(look.notes.some((n) => /Avenir Next, Menlo: a \.pptx names a font and cannot embed one, so the system's face is drawn only where the machine that opens the file has it/.test(n)));
  assert.ok(!look.notes.some((n) => /the kit's own faces \(Manrope, DM Mono\)/.test(n)), "the kit's faces are not the default here");
  // Dark takes the system's dark declarations; the deck's own roles still win.
  assert.deepEqual([resolveLook({ dark: true }, { pin: TIDE_PIN, tokenFiles: TIDE }).colours.bg, resolveLook({ dark: true }, { pin: TIDE_PIN, tokenFiles: TIDE }).colours.ink], ["0B1D2A", "E3EFEB"]);
  const own = resolveLook({ roles: { accent: "#cc0000", display: "Georgia, serif" } }, { pin: TIDE_PIN, tokenFiles: TIDE });
  assert.deepEqual([own.colours.accent, own.fonts.display, own.fonts.body], ["CC0000", "Georgia", "Avenir Next"]);
  // A colour the file cannot hold falls back per role, with a note that names it.
  const oklch = resolveLook({}, { pin: { system: "house-ui", tokens: ["t.css"] }, tokenFiles: { "t.css": ":root { --house-ink: #1d2433; --house-paper: #fbfaf7; --house-accent: oklch(0.62 0.17 255); }" } });
  assert.equal(oklch.colours.accent, KIT_COLOURS.light.accent);
  assert.ok(oklch.notes.some((n) => /look\.roles\.accent is "oklch\(0\.62 0\.17 255\)", not a colour a \.pptx can hold/.test(n)));
  // An unpinned repo is the kit's, as before.
  assert.equal(resolveLook({}).colours.accent, KIT_COLOURS.light.accent);
});
