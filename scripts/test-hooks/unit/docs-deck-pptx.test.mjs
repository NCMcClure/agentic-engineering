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
import { REPO, tempDir, tempRepo } from "./helpers.mjs";

const DOCS = path.join(REPO, "plugins", "agentic-engineering", "skills", "docs");
const lib = (f) => path.join(DOCS, "scripts", "lib", f);
const { planPptx, dumpPptx, dumpMarkdown, checkDump, pptxPass, estimateLines, containIn, FINDINGS, MASTERS, PLACEHOLDER } = await import(lib("deck-pptx.mjs"));
const { resolveLook, hexOf, familyOf, KIT_COLOURS, KIT_FONTS } = await import(lib("deck-look.mjs"));
const { readZip, ZipError } = await import(lib("zip.mjs"));
const { findSoffice, sofficeArgs, pdfPages, pathUrl } = await import(lib("office.mjs"));
const { lockHash } = await import(lib("studio.mjs"));
const { pptxLayout, pptxDownload } = await import(lib("pptx-home.mjs"));
const { applySpec, main: writeMain } = await import(path.join(DOCS, "pptx", "write.mjs"));
const { pptx, render, RENDER_SAYS, VISUAL, imageSize } = await import(path.join(DOCS, "scripts", "commands", "deck-pptx.mjs"));
const { makeContext } = await import(path.join(DOCS, "scripts", "commands", "deck.mjs"));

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
  assert.equal(hexOf("hsl(1 2% 3%)"), null);
  assert.equal(familyOf("system-ui, sans-serif"), null);
});

test("deck pptx without the builder installed exits 2 with the setup hint", async (t) => {
  const { dir } = tempRepo(t, "pptx-repo-");
  const home = tempDir(t, "pptx-home-");
  writeDeck(dir, everyTreatment());
  let err = "";
  const ctx = makeContext({ cwd: dir, env: { PT_HOME: home, PATH: "" }, out: () => {}, err: (s) => { err += s; } });
  assert.equal(await pptx([NAME, "--repo", dir], ctx), 2);
  assert.equal(err, "the .pptx builder is not installed: run `pt setup --pptx` to see what it downloads, then `pt setup --pptx --yes` on the person's yes\n");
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

test("deck pptx writes the file, text.md and checks.json, and prints the pass sentence", async (t) => {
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
  const checks = JSON.parse(fs.readFileSync(path.join(scratch, "checks.json"), "utf8"));
  assert.equal(checks.ok, true);
  assert.equal(checks.visualCheck, "not run", "checks.json never says a slide was looked at");
  assert.equal(checks.tables, 1);
  assert.equal(checks.charts, 3);

  // A check that finds something: the file is still written, and the message says so.
  out = "";
  const bad = { ...ctx, node: fakeBuilder([], (slides) => { slides[2].texts = ["TBD"]; return slides; }) };
  assert.equal(await pptx([NAME, "--repo", repo, "--no-titles"], bad), 1);
  assert.ok(fs.existsSync(path.join(scratch, `${NAME}.no-titles.pptx`)), "--no-titles goes to the scratch folder, not over the deliverable");
  assert.match(out, /error: placeholder-text: slide 'claim': placeholder text "TBD" in "TBD"/);
  assert.match(out, /1 finding: the file was written all the same; fix the deck and build again\./);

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
  assert.deepEqual(args, ["--headless", "--norestore", "--nolockcheck", "-env:UserInstallation=file:///tmp/p%20f", "--convert-to", "pdf", "--outdir", "/d/render", "/d/x.pptx"]);
  assert.equal(pdfPages(Buffer.from("<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type /Page>>")), 2);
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
  return { repo, file, calls, ctx, said: () => { const s = out; out = ""; return s; }, render: path.join(repo, ".agents", "picture-this", "drafts", "decks", NAME, "render") };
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
});

test("render, outcome 2: the PDF alone, without pdftoppm, and it says what was not made", async (t) => {
  const w = renderWorld(t);
  assert.equal(await render([NAME, "--repo", w.repo], w.ctx(3, { pdftoppm: null })), 0);
  const pdf = `.agents/picture-this/drafts/decks/${NAME}/render/${NAME}.pdf`;
  assert.equal(w.said(), `rendered ${pdf} (3 pages). Page images were not made because \`pdftoppm\` is not on PATH: read the PDF page by page. Contact sheets were not made.\n${RENDER_SAYS.fonts}\n`);
  assert.equal(await render([NAME, "--repo", w.repo, "--json"], w.ctx(3, { pdftoppm: null })), 0);
  assert.deepEqual(JSON.parse(w.said()), { ok: true, visualCheck: "pdf only", missing: ["pdftoppm"], file: `.agents/narrative/${NAME}/out/${NAME}.pptx`, pdf, pages: 3, slides: 3 });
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
