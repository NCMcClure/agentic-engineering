// The kit's colours, held to what each role is used for. Contrast is
// arithmetic, so it is computed here with the checker the figure and present
// routes tell an agent to run (scripts/contrast-check.mjs), in both themes:
// text at 4.5:1, a mark or text 24px and over at 3:1. A role that passes only
// 3:1 is for marks and large text, so the deck's stylesheets may set small
// text in it nowhere.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { REPO } from "./helpers.mjs";

const DOCS = path.join(REPO, "plugins", "agentic-engineering", "skills", "docs");
const { contrast, parseColor } = await import(pathToFileURL(path.join(DOCS, "scripts", "contrast-check.mjs")).href);
const { KIT_COLOURS } = await import(pathToFileURL(path.join(DOCS, "scripts", "lib", "deck-look.mjs")).href);
const kitCss = fs.readFileSync(path.join(DOCS, "kit", "kit.css"), "utf8");

/** A token's value in each theme: kit.css declares the light set first and the dark set after it. */
function token(name) {
  const found = [...kitCss.matchAll(new RegExp(`--pt-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`, "g"))].map((m) => m[1].toLowerCase());
  assert.equal(found.length, 2, `--pt-${name} is declared once per theme`);
  return { light: found[0], dark: found[1] };
}
const ratio = (fg, bg) => contrast(parseColor(fg), parseColor(bg));

/** [foreground, background, the least ratio, what the pair is used for]. */
const PAIRS = [
  ["ink", "bg", 4.5, "text"], ["ink", "top", 4.5, "text on a surface"],
  ["ink-2", "bg", 4.5, "small text"], ["ink-2", "top", 4.5, "small text on a surface"],
  ["ink-3", "bg", 3, "marks and text 24px and over"], ["ink-3", "top", 3, "marks and large text on a surface"],
  ["accent", "bg", 3, "the one mark"], ["accent", "top", 3, "the one mark on a surface"],
  ["accent-ink", "bg", 4.5, "the accent as text"], ["accent-ink", "top", 4.5, "the accent as text on a surface"],
  ["accent-ink", "accent-soft", 4.5, "the accent as text on its tint"],
  ["bg", "accent-ink", 4.5, "text on a filled accent"],
];

test("every kit colour pair passes the ratio its use needs, in both themes", () => {
  const failed = [];
  for (const theme of ["light", "dark"]) {
    for (const [fg, bg, least, use] of PAIRS) {
      const r = ratio(token(fg)[theme], token(bg)[theme]);
      if (r < least) failed.push(`${theme}: --pt-${fg} on --pt-${bg} is ${r.toFixed(2)}:1, under ${least}:1 for ${use}`);
    }
  }
  assert.deepEqual(failed, []);
});

test("the .pptx builder's copy of the kit colours is the kit's", () => {
  const roles = { bg: "bg", surface: "top", ink: "ink", "ink-2": "ink-2", "ink-3": "ink-3", rule: "rule", line: "line-2", accent: "accent", "accent-ink": "accent-ink", "accent-soft": "accent-soft" };
  for (const theme of ["light", "dark"]) {
    for (const [role, name] of Object.entries(roles)) {
      assert.equal(`#${KIT_COLOURS[theme][role]}`.toLowerCase(), token(name)[theme], `${theme} ${role}`);
    }
  }
});

/** The rules that set text in the third ink, each 24px or over, and why. Anything else is small text. */
const LARGE_QUIET = new Map([
  [".pt-deck .pt-deck-side-items > li", "a comparison's items, 34px"],
  [".pt-deck .pt-deck-lb-list li b, .pt-deck .pt-deck-lb-rows li b", "a leaderboard's rank, in rows of 24px and 34px, weight 800"],
  [".pt-deck .pt-deck-gl-steps li b", "a galley step's number, 28px"],
]);

/** Every rule of a stylesheet, comments removed: [selector, declarations]. */
function rules(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((chunk) => chunk.split("{")).filter((p) => p.length === 2).map(([sel, body]) => [sel.trim().replace(/\s+/g, " "), body]);
}

test("the deck sets small text in neither the third ink nor the bare accent", () => {
  const found = [];
  for (const file of ["deck.css", "galley.css", "leaderboard.css"]) {
    for (const [sel, body] of rules(fs.readFileSync(path.join(DOCS, "kit", "deck", file), "utf8"))) {
      if (/(?:^|[;\s])(?:color|fill)\s*:\s*var\(--pt-deck-ink-3\)/.test(body) && !LARGE_QUIET.has(sel)) found.push(`${file}: ${sel} sets text in --pt-deck-ink-3`);
      if (/(?:^|[;\s])color\s*:\s*var\(--pt-deck-accent\)/.test(body)) found.push(`${file}: ${sel} sets text in --pt-deck-accent (use --pt-deck-accent-ink)`);
    }
  }
  assert.deepEqual(found, []);
});
