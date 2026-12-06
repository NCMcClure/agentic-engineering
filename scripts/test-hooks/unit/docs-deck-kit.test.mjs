// The deck tier of picture-this's kit (kit/deck/): the components a web deck
// is drawn with. CI cannot render React here (the repo has no dependencies),
// so what a camera and a checker rely on is read off the source: the root's
// attributes, the ready and measure handle, the views that take no input, a
// layout for every treatment, a renderer for every block, and the roles and
// print rules in deck.css. The determinism and import rules are held by
// docs-figure-purity, which reads every kit file, these included.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { REPO } from "./helpers.mjs";

const DECK = path.join(REPO, "plugins", "agentic-engineering", "skills", "docs", "kit", "deck");
const read = (rel) => fs.readFileSync(path.join(DECK, rel), "utf8");
/** Source with comments removed, so a rule is matched against code only. */
const bare = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const FILES = ["deck.tsx", "slide.tsx", "layouts.tsx", "blocks.tsx", "embed.tsx", "presenter.tsx", "deck.css", "README.md"];
const CODE = FILES.filter((f) => f.endsWith(".tsx"));
/** deck.json's treatments and block kinds (B1). */
const TREATMENTS = ["title", "section", "statement", "number", "points", "steps", "compare", "table", "chart", "figure", "clip", "quote", "code", "close"];
const BLOCK_KINDS = ["text", "points", "number", "table", "chart", "image", "figure", "clip", "quote", "code", "compare"];
/** The keys of an object literal exported under `name`, read off the source. */
function literalKeys(source, name) {
  const start = source.search(new RegExp(`export const ${name}\\b[^=]*=\\s*\\{`));
  assert.ok(start >= 0, `exports ${name}`);
  const open = source.indexOf("{", source.indexOf("=", start));
  let depth = 0, end = open;
  for (; end < source.length; end += 1) {
    if (source[end] === "{") depth += 1;
    if (source[end] === "}" && --depth === 0) break;
  }
  return [...source.slice(open + 1, end).matchAll(/(?:^|,)\s*([a-z]+)\s*:/g)].map((m) => m[1]);
}

test("the deck tier has its eight files", () => {
  for (const rel of FILES) assert.ok(fs.existsSync(path.join(DECK, rel)), `deck/${rel}`);
});

test("the root says it is a deck, never a stage, and says when it is ready", () => {
  const deck = bare(read("deck.tsx"));
  assert.match(deck, /data-pt-deck=""/, "the root carries data-pt-deck");
  assert.match(deck, /setAttribute\("data-pt-deck-ready", key\)/, "and sets data-pt-deck-ready to its key");
  assert.match(deck, /removeAttribute\("data-pt-deck-ready"\)/, "and takes it away while a new frame settles");
  assert.match(deck, /document\.fonts/, "ready waits for fonts");
  assert.match(deck, /\.decode\(\)/, "and for every image to decode");
  assert.match(deck, /\[data-pt-stage\]/, "and for every nested figure stage");
  for (const rel of CODE) {
    const source = bare(read(rel));
    assert.doesNotMatch(source, /data-pt-stage=|setAttribute\("data-pt-stage"/, `${rel}: a deck is not a stage: the camera waits for every stage on the page to be ready`);
  }
  // The ready key names the slide, the step and the view.
  assert.match(deck, /const readyKey = \(slide: string, step: string, view: DeckView\) => `\$\{slide\}:\$\{step\}:\$\{view\}`/);
});

test("the measure handle reports the current slide's fit, and nothing but deck.tsx asks for frames", () => {
  const deck = bare(read("deck.tsx"));
  assert.match(deck, /window\.__ptDeck = handle/);
  assert.match(deck, /const handle: DeckHandle = \{[\s\S]*?\bslides\b[\s\S]*?\bcurrent\b[\s\S]*?\bmeasure\b/);
  for (const key of ["outside", "clipped", "overlaps", "small", "words"]) assert.match(deck, new RegExp(`\\b${key}\\b`), `measure reports ${key}`);
  assert.match(deck, /export const MIN_TEXT_PX = \d+;/, "the size floor is a named constant");
  assert.match(deck, /scrollHeight > [^\n]*clientHeight|scrollWidth > [^\n]*clientWidth/, "clipped text is scroll size past client size");
  assert.match(deck, /getBoundingClientRect/, "overlap is measured from boxes");
  assert.doesNotMatch(deck, /\bperformance\.now\b/, "the deck's clock is the frame timestamp");
  for (const rel of CODE.filter((f) => f !== "deck.tsx")) assert.doesNotMatch(bare(read(rel)), /\brequestAnimationFrame\b/, `${rel}: only deck.tsx asks for frames`);
});

test("still, print and notes take their slide from the query and mount no key, click or channel handler", () => {
  const deck = bare(read("deck.tsx"));
  assert.match(deck, /const LIVE_VIEWS: readonly DeckView\[\] = \["present", "presenter"\];/);
  assert.match(deck, /const live = LIVE_VIEWS\.includes\(view\);/);
  for (const view of ["present", "presenter", "still", "print", "notes"]) assert.match(deck, new RegExp(`"${view}"`), view);
  // Every listener and channel lives in an effect that returns at once outside a live view.
  const handlers = [...deck.matchAll(/addEventListener\(|new BroadcastChannel\(|window\.open\(|localStorage\./g)];
  assert.ok(handlers.length >= 4, "the live views listen for keys, clicks, the hash, and the other window");
  for (const m of handlers) {
    const effect = deck.lastIndexOf("useEffect(() => {", m.index);
    assert.ok(effect >= 0, `${m[0]} at ${m.index} sits in an effect`);
    const body = deck.slice(effect + "useEffect(() => {".length).trimStart();
    assert.ok(body.startsWith("if (!live) return;"), `${m[0]} at ${m.index}: its effect starts with 'if (!live) return;'`);
  }
  // A click is handled only in a live view.
  for (const m of deck.matchAll(/\bon(Click|KeyDown|PointerDown)=\{/g)) assert.equal(deck.slice(m.index + m[0].length, m.index + m[0].length + 7), "live ? ", `${m[0]} at ${m.index} is guarded by live`);
  // The other files take no input of their own.
  for (const rel of CODE.filter((f) => f !== "deck.tsx")) {
    const source = bare(read(rel));
    assert.doesNotMatch(source, /addEventListener\(|BroadcastChannel|window\.open\(|localStorage|\bon(Click|KeyDown|KeyUp|PointerDown|MouseDown)=/, `${rel}: input is deck.tsx's, and only in a live view`);
  }
  // The query is where still, print and notes read their slide and step.
  assert.match(deck, /URLSearchParams/);
  assert.match(deck, /get\("slide"\)/);
  assert.match(deck, /get\("step"\)/);
});

test("every treatment has a layout that marks its regions", () => {
  const source = bare(read("layouts.tsx"));
  assert.deepEqual(literalKeys(source, "LAYOUTS").sort(), [...TREATMENTS].sort());
  assert.match(source, /data-pt-region/);
  // Each layout function names at least one region, by attribute or through the Region helper.
  for (const m of source.matchAll(/^function (\w+Layout)\(/gm)) {
    const next = source.indexOf("\nfunction ", m.index + 1);
    const body = source.slice(m.index, next < 0 ? undefined : next);
    assert.match(body, /<Region |<Slide |data-pt-region=/, `${m[1]} marks a region`);
  }
});

test("every block kind has a renderer, and a chart draws bar, line and pie with the kit's flat shapes", () => {
  const blocks = bare(read("blocks.tsx"));
  assert.deepEqual(literalKeys(blocks, "BLOCKS").sort(), [...BLOCK_KINDS].sort());
  for (const type of ["bar", "line", "pie"]) assert.match(blocks, new RegExp(`"${type}"`), `a ${type} chart`);
  assert.match(blocks, /from "\.\.\/flat\/panel"/, "a bar is the kit's Bar");
  assert.match(blocks, /from "\.\.\/flat\/chart"/, "an axis is the kit's Axis");
  const embed = bare(read("embed.tsx"));
  assert.match(embed, /export function Embed\(/);
  assert.match(embed, /export function Clip\(/);
  assert.match(embed, /\bstill\b/, "a figure in a still view is held still, so its stage reports ready");
  assert.match(embed, /\bbeats\b/, "a figure with beats holds one per step");
  assert.match(embed, /<video\b/);
  assert.match(embed, /\bmuted\b/);
});

test("the other files export what a bespoke slide and a presenter need", () => {
  assert.match(bare(read("deck.tsx")), /export function Deck\(/);
  assert.match(bare(read("deck.tsx")), /export \{[^}]*\buseDeck\b[^}]*\} from "\.\/slide"|export function useDeck\(/);
  for (const name of ["Slide", "Step", "Notes"]) assert.match(bare(read("slide.tsx")), new RegExp(`export function ${name}\\(`), name);
  const presenter = bare(read("presenter.tsx"));
  assert.match(presenter, /export function Presenter\(/);
  for (const word of ["said", "elapsed", "minutes", "cuttable"]) assert.match(presenter, new RegExp(`\\b${word}\\b`), `the presenter shows ${word}`);
});

test("deck.css holds the roles and the print rules, and nothing moves on its own", () => {
  const css = bare(read("deck.css"));
  for (const role of ["bg", "surface", "ink", "ink-2", "accent", "rule", "display", "body", "mono"]) assert.match(css, new RegExp(`--pt-deck-${role}\\s*:`), `--pt-deck-${role}`);
  assert.match(css, /@page\b/);
  assert.match(css, /@media print/);
  assert.match(css, /prefers-reduced-motion/, "reduced motion is honoured in the stylesheet too");
  const kit = bare(fs.readFileSync(path.join(DECK, "..", "kit.css"), "utf8"));
  assert.match(kit, /\.pt-stage, \.pt-term, \.pt-deck \{/, "a deck wears the house tokens");
  assert.match(kit, /\.pt-deck\[data-pt-theme="dark"\]/, "in dark too");
  assert.match(bare(read("deck.tsx")), /import "\.\/deck\.css";/);
  assert.match(bare(read("deck.tsx")), /import "\.\.\/kit\.css";/);
});

test("accessibility: slides are labelled sections with headings, and the stage has a label", () => {
  const deck = bare(read("deck.tsx"));
  const slide = bare(read("slide.tsx"));
  assert.match(deck + slide, /<section\b/);
  assert.match(deck + slide, /aria-roledescription="slide"/);
  assert.match(slide, /<h1\b|createElement\(level === 1 \? "h1" : "h2"/);
  assert.match(deck, /data-pt-deck-stage=""[^>]*aria-label=|aria-label=[^>]*data-pt-deck-stage=""/);
  assert.match(deck, /prefers-reduced-motion: reduce/);
});

test("the README states the protocol a camera codes against, in plain words", () => {
  const readme = read("README.md");
  for (const word of ["data-pt-deck", "data-pt-deck-ready", "window.__ptDeck", "measure()", "view=still", "view=print", "view=notes", "view=presenter", "MIN_TEXT_PX"]) assert.ok(readme.includes(word), word);
  assert.doesNotMatch(readme, /\u2014|\u2013/, "no em-dash or en-dash");
  assert.doesNotMatch(readme, /\r/, "LF endings");
});

test("a figure on a slide holds ready back until its stage is there: the wrapper is drawn at once, the stage when its module has loaded", () => {
  const deck = bare(read("deck.tsx"));
  // The rule itself, run: the text of the function the deck calls, with its two type annotations taken off.
  const start = deck.indexOf("export const figuresMounted");
  assert.ok(start >= 0, "deck.tsx exports figuresMounted");
  const text = deck.slice(start, deck.indexOf(";\n", start) + 1).replace("export const figuresMounted =", "return").replace("(el: Element): boolean =>", "(el) =>");
  const figuresMounted = new Function(text)();
  const root = (figures) => ({ querySelectorAll: (sel) => (sel === "[data-pt-figure]" ? figures : []) });
  const wrapper = (inside) => ({ querySelector: (sel) => (sel.split(", ").some((one) => inside.includes(one)) ? {} : null) });
  assert.equal(figuresMounted(root([])), true, "a deck with no figure waits for none");
  assert.equal(figuresMounted(root([wrapper([])])), false, "a wrapper with no stage in it yet is a figure still loading");
  assert.equal(figuresMounted(root([wrapper(["[data-pt-stage]"])])), true);
  assert.equal(figuresMounted(root([wrapper(["[data-pt-stage]"]), wrapper([])])), false, "every figure, not the first");
  assert.equal(figuresMounted(root([wrapper(["[data-pt-error]"])])), true, "a figure that failed to draw is an error for the camera to report, not a wait that never ends");
  // And it is what the ready effect asks before it looks at the stages, and looks again when the page changes.
  assert.match(deck, /const stagesReady = \(\) => figuresMounted\(el\) && \[\.\.\.el\.querySelectorAll\("\[data-pt-stage\]"\)\]/);
  assert.match(deck, /observer\.observe\(el, \{ subtree: true, childList: true,/, "a stage that arrives later is seen");
  // The wrapper is drawn by Embed itself, with nothing awaited before it.
  const embed = bare(read("embed.tsx"));
  assert.match(embed, /<div className="pt-deck-figure" data-pt-figure=\{name \?\? ""\}>\s*<Figure\b/);
  assert.doesNotMatch(embed, /\bSuspense\b|\blazy\(/, "Embed does not defer its own wrapper");
  assert.match(read("README.md"), /every `figure` block's wrapper \(`data-pt-figure`\) holds its stage/);
});

test("a treatment, a block kind or a slide id that names a property every object has finds no layout, renderer or bespoke slide", () => {
  const deck = bare(read("deck.tsx")), blocks = bare(read("blocks.tsx"));
  const own = (table, key) => new RegExp(`Object\\.prototype\\.hasOwnProperty\\.call\\(${table}, ${key.replace(/\./g, "\\.")}\\)`);
  assert.match(deck, own("LAYOUTS", "slide.treatment"));
  assert.match(deck, own("bespoke", "slide.id"));
  assert.match(blocks, own("BLOCKS", "block.kind"));
  assert.doesNotMatch(deck, /= LAYOUTS\[slide\.treatment\];|= bespoke\?\.\[slide\.id\];/, "no bare lookup is left beside the guarded one");
  assert.doesNotMatch(blocks, /= BLOCKS\[block\.kind\] as/);
});

test("a chart value below 0 is drawn as an error the camera reports, as the checker and the .pptx builder refuse it", () => {
  const blocks = bare(read("blocks.tsx"));
  const chart = blocks.slice(blocks.indexOf("export function ChartBlock"), blocks.indexOf("function FigureBlock"));
  assert.match(chart, /some\(\(v\) => v < 0\)/);
  assert.match(chart, /data-pt-error=""[^\n]*a chart value is below 0/);
  assert.ok(chart.indexOf("data-pt-error") < chart.indexOf("<BarChart"), "refused before anything is drawn");
});

test("the README and the checker agree on steps: a whole number", () => {
  const readme = read("README.md");
  assert.match(readme, /A slide's `steps` is a whole number/);
  assert.doesNotMatch(readme, /a list with one entry per step/);
});
