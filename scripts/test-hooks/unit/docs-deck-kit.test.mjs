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
const FILES = ["deck.tsx", "slide.tsx", "layouts.tsx", "blocks.tsx", "embed.tsx", "presenter.tsx", "leaderboard.tsx", "galley.tsx", "deck.css", "leaderboard.css", "galley.css", "fonts/manrope.woff2", "fonts/dmmono-300.woff2", "fonts/OFL.txt", "README.md"];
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

test("the deck tier has its files: the deck, the three families, the two house faces and their licence", () => {
  for (const rel of FILES) assert.ok(fs.existsSync(path.join(DECK, rel)), `deck/${rel}`);
  assert.deepEqual(fs.readdirSync(DECK, { recursive: true }).map(String).filter((rel) => fs.statSync(path.join(DECK, rel)).isFile()).map((rel) => rel.split(path.sep).join("/")).sort(), [...FILES].sort(), "and no file this list does not name");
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

/** A function the deck exports, run: its text with the type annotations named here taken off. */
function lifted(name, strip) {
  const deck = bare(read("deck.tsx"));
  const start = deck.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `deck.tsx exports ${name}`);
  let text = deck.slice(start, deck.indexOf("\n}\n", start) + 2).replace("export function", "return function");
  for (const [from, to] of strip) { assert.ok(text.includes(from), `${name} is written with ${from}`); text = text.replace(from, to); }
  return new Function(text)();
}

test("clipped has a tolerance tied to the line height: an unclipped title's line spacing is not a finding", () => {
  const clipSlack = lifted("clipSlack", [["(lineHeight: number): number", "(lineHeight)"]]);
  // Seen on a two-line title set tight: scrollHeight 142 against clientHeight 138, at a line height of 46.
  assert.ok(142 - 138 <= clipSlack(46), "four pixels of line spacing are within a 46 pixel line's slack");
  assert.ok(clipSlack(46) < 46 / 2, "and half a line cut off is still clipped");
  assert.ok(clipSlack(20) >= 1 && clipSlack(0) >= 1 && clipSlack(Number.NaN) >= 1, "never under a pixel, whatever the line height reads as");
  const deck = bare(read("deck.tsx"));
  assert.match(deck, /el\.scrollHeight > el\.clientHeight \+ clipSlack\(/, "the height test uses it");
});

test("a clipped element is reported once: the innermost one, not its region as well", () => {
  const innermost = lifted("innermost", [["(found: Element[]): Element[]", "(found)"]]);
  const el = (name, inside = []) => ({ name, contains: (other) => other.name === name || inside.includes(other.name) });
  const h1 = el("h1"), header = el("header", ["h1"]), body = el("body-region", ["p"]), aside = el("aside");
  assert.deepEqual(innermost([header, h1]).map((e) => e.name), ["h1"], "the heading, not the header that holds it");
  assert.deepEqual(innermost([header, body, aside]).map((e) => e.name), ["header", "body-region", "aside"], "a region whose own content is too tall is still reported");
  assert.deepEqual(innermost([]), []);
  assert.match(bare(read("deck.tsx")), /innermost\(/, "measure uses it");
});

const STYLES = ["deck.css", "leaderboard.css", "galley.css"];

test("a look differs in kind: the root says its family, ground, titling and mark, and each family is the checker's", async () => {
  const { FAMILIES, GROUNDS, TITLINGS, MARKS } = await import("../../../plugins/agentic-engineering/skills/docs/scripts/lib/deck.mjs");
  const deck = bare(read("deck.tsx")), slide = bare(read("slide.tsx"));
  for (const attr of ["family", "ground", "titling", "mark"]) assert.match(deck, new RegExp(`data-pt-${attr}=\\{kind\\.${attr}\\}`), `the root carries data-pt-${attr}`);
  assert.deepEqual(literalKeys(deck, "FAMILIES").sort(), [...FAMILIES].sort(), "a layout family for every family the checker takes");
  for (const family of FAMILIES) assert.match(slide, new RegExp(`\\b${family}: \\{ ground: "[a-z]+", titling: "[a-z]+", mark: "[a-z]+" \\}`), `${family} has a ground, a titling and a mark of its own`);
  assert.match(slide, /Object\.prototype\.hasOwnProperty\.call\(KINDS, look\.family\)/, "a family is an own key: 'constructor' names none");
  for (const [name, list] of [["GROUNDS", GROUNDS], ["TITLINGS", TITLINGS], ["MARKS", MARKS]]) assert.match(slide, new RegExp(`const ${name}: readonly string\\[\\] = \\[${list.map((v) => `"${v}"`).join(", ")}\\];`), `${name} is the checker's list`);
  // A family draws its own chrome and its own layouts, and a treatment it has none for is the house's.
  assert.match(deck, /family\.layouts\[slide\.treatment\] \?\? LAYOUTS\[slide\.treatment\]/);
  for (const rel of ["leaderboard.tsx", "galley.tsx"]) {
    const source = bare(read(rel));
    assert.match(source, /export const [A-Z]+: Family = \{\s*Chrome: \w+,\s*layouts: \{/, `${rel} exports a family`);
    for (const treatment of TREATMENTS) assert.match(source, new RegExp(`\\b${treatment}: `), `${rel} lays out ${treatment}`);
    assert.match(source, /data-pt-chrome=""/, `${rel}: its chrome is never measured`);
  }
  // The stylesheet honours each value of each key.
  const css = STYLES.map((rel) => bare(read(rel))).join("\n");
  for (const ground of ["grid", "bands"]) assert.match(css, new RegExp(`data-pt-rules="${ground}"`));
  assert.match(css, /\[data-pt-titling="small"\]/);
  for (const mark of ["rule", "bar"]) assert.match(css, new RegExp(`\\[data-pt-mark="${mark}"\\]`));
  for (const family of ["leaderboard", "galley"]) assert.match(css, new RegExp(`\\[data-pt-family="${family}"\\]`));
});

test("every colour and face a deck is drawn in is a role: the house palette and faces are default role values and nothing else", () => {
  for (const rel of [...STYLES, ...CODE]) {
    const source = bare(read(rel));
    assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b(?![^\n]*format)/, `${rel}: no colour is written as a value`);
    assert.doesNotMatch(source, /\b(?:rgb|hsl|oklch)a?\(/, `${rel}: no colour is written as a value`);
  }
  for (const rel of STYLES) {
    const css = bare(read(rel));
    // A kit token (--pt-ink, --pt-font-sans) is read in one place: the default of the role that stands for it.
    for (const m of css.matchAll(/var\((--pt-(?!deck-)[a-z0-9-]+)/g)) {
      const line = css.slice(css.lastIndexOf("\n", m.index) + 1, css.indexOf("\n", m.index));
      assert.match(line, /^\s*--pt-deck-[a-z0-9-]+:/, `${rel}: ${m[1]} is read outside a role's default: ${line.trim().slice(0, 90)}`);
    }
    // The shipped faces are named by @font-face and by the three type roles' defaults.
    for (const m of css.matchAll(/"PT Deck [^"]+"/g)) {
      const line = css.slice(css.lastIndexOf("\n", m.index) + 1, css.indexOf("\n", m.index));
      assert.match(line, /^\s*(?:font-family: "PT Deck [^"]+";|--pt-deck-(?:display|body|mono):)/, `${rel}: ${m[0]} is named outside @font-face and a type role's default`);
    }
    assert.doesNotMatch(css, /font-family:\s*(?!\s|var\(--pt-deck-(?:display|body|mono)\)|"PT Deck)/, `${rel}: every font-family is a type role`);
    assert.doesNotMatch(css, /gradient\(|box-shadow|text-shadow|filter:/, `${rel}: no gradient, shadow or glow`);
  }
  // A chart draws with the kit's flat shapes, which read kit tokens: on a deck those are the roles.
  assert.match(bare(read("deck.css")), /\.pt-deck-chart \{[^}]*--pt-ink: var\(--pt-deck-ink\);[^}]*--pt-accent: var\(--pt-deck-accent\);/);
});

test("the house faces ship with the deck tier, small and licensed, and are fetched only when a role still names them", () => {
  const bytes = ["fonts/manrope.woff2", "fonts/dmmono-300.woff2", "fonts/OFL.txt"].reduce((sum, rel) => sum + fs.statSync(path.join(DECK, rel)).size, 0);
  assert.ok(bytes < 300 * 1024, `${bytes} bytes of fonts and licence`);
  for (const rel of ["fonts/manrope.woff2", "fonts/dmmono-300.woff2"]) assert.equal(fs.readFileSync(path.join(DECK, rel)).subarray(0, 4).toString("latin1"), "wOF2", `${rel} is a WOFF2 file`);
  const licence = read("fonts/OFL.txt");
  assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(licence, /The Manrope Project Authors/);
  assert.match(licence, /The DM Mono Project Authors/);
  assert.doesNotMatch(licence, /\r/, "LF endings");
  const css = bare(read("deck.css"));
  assert.equal([...css.matchAll(/@font-face\s*\{[^}]*url\("\.\/fonts\/[a-z0-9-]+\.woff2"\)[^}]*\}/g)].length, 2, "two faces, each from a file beside the stylesheet");
  // A browser fetches an @font-face file when text is set in that family, so a look or a design system that names its own faces loads neither.
  assert.match(read("README.md"), /fetched\s+only when a role still names/);
});
