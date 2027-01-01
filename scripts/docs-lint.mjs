#!/usr/bin/env node
// The docs contract, checked. docs/ at the repo root is the published tree: a
// separate site pulls it and compiles it with fumadocs, which this repo cannot
// install, so this lint holds the subset of MDX the site agreed to compile.
// The rules are stated in .agents/rules/dev-rules.md, "The docs tree"; change
// both together. Node 22 stdlib only, no MDX parser: a small tokenizer finds
// frontmatter, fenced code, and inline code, and nothing inside code is linted.
// It also holds the links to the site from outside docs/ (the READMEs, the
// manifest, the plugin's markdown) to pages that exist here.
//
// Usage: node scripts/docs-lint.mjs [--root <dir>]
//        node scripts/docs-lint.mjs [--root <dir>] --profile [page or folder under docs/ ...]
//        node scripts/docs-lint.mjs [--root <dir>] --figures
//
// Prints `file:line: message` per finding and sets exit code 1 on any. A tree
// without docs/meta.json is not on the contract yet: one line, exit 0.
// --profile runs the writing profile's checks instead (lintProfile below),
// which the gate runs too: a heuristic finding prints as `note: file:line:
// message` and alone leaves the exit code 0.
import fs from "node:fs";
import path from "node:path";
import { AREA_PLUGIN, DOCS_SITE, isHistory, walk } from "./lib.mjs";

export const DOCS = "docs";
const ASSETS = "assets";
const REPO_URL = "https://github.com/protospatial/protoform/blob/main";
// The root README's pictures live in docs/assets too; the ones it names need no Figure.
const README = "README.md";

// Each component the site provides, and the attributes it takes: a string, a
// fixed set of strings, or a bare boolean. Anything else is not MDX the site compiles.
const STRING = "string", BARE = "bare";
const COMPONENTS = {
  Callout: { type: ["info", "warn", "warning", "error", "success", "idea"], title: STRING },
  Cards: {},
  Card: { title: STRING, description: STRING, href: STRING },
  Steps: {},
  Step: {},
  Tabs: {},
  Tab: { title: STRING },
  Accordions: {},
  Accordion: { title: STRING },
  Files: {},
  Folder: { name: STRING, defaultOpen: BARE },
  File: { name: STRING },
  Figure: { src: STRING, alt: STRING, caption: STRING },
};
const REQUIRED = { Figure: ["src", "alt"] };
const META_KEYS = new Set(["title", "description", "pages", "defaultOpen", "collapsible"]);
// The meta.json keys fumadocs reads as booleans: a folder open on first load, and whether it folds at all.
const META_BOOLEANS = ["defaultOpen", "collapsible"];
// A page's tags, as the site's schema takes them: a one-line flow list of three to
// seven lowercase words, each letters and digits joined by single hyphens, none twice.
export const TAGS_MIN = 3, TAGS_MAX = 7;
const TAG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** The whole body of a page of the final map that is not written yet. */
export const PLACEHOLDER = "This page is being written.";

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const posix = (p) => p.split(path.sep).join("/");
const readText = (p) => fs.readFileSync(p, "utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
const inside = (dir, p) => { const r = path.relative(dir, p); return r !== "" && !r.startsWith("..") && !path.isAbsolute(r); };

/** The tree is on the contract once docs/meta.json exists; until then nothing under docs/ is linted. */
export const isLive = (root) => isFile(path.join(root, DOCS, "meta.json"));

/** The dark sibling the site pairs with a light file: `.light.` becomes `.dark.`, else `.dark` goes before the extension. */
export function darkSibling(file) {
  const dir = path.posix.dirname(file), base = path.posix.basename(file);
  if (base.includes(".light.")) return path.posix.join(dir, base.replace(".light.", ".dark."));
  const ext = path.posix.extname(base);
  return path.posix.join(dir, `${base.slice(0, base.length - ext.length)}.dark${ext}`);
}
const isDarkName = (file) => path.posix.basename(file).includes(".dark.");

/** Files under docs/assets/ the root README names: the banner and the front page's figures. */
function readmeAssets(root) {
  const p = path.join(root, README);
  if (!isFile(p)) return new Set();
  return new Set([...readText(p).matchAll(/\bdocs\/assets\/[^\s"'()<>`]+/g)].map((m) => m[0]));
}

// ---- tokenizer --------------------------------------------------------------

/**
 * A page split into its frontmatter and its body, the body with every code
 * character blanked to a space (newlines kept, so offsets and lines still
 * line up): fenced blocks (``` or ~~~, indented up to three spaces, closed by
 * a fence of the same character at least as long) and inline code spans (a
 * run of n backticks closed by the next run of exactly n on the same line).
 */
export function tokenize(text) {
  let fm = null, fmEnd = 0;
  const lines = text.split("\n");
  if (lines[0] === "---") {
    const close = lines.findIndex((l, i) => i > 0 && /^---[ \t]*$/.test(l));
    if (close > 0) { fm = lines.slice(1, close); fmEnd = close + 1; }
  }
  const prose = lines.map((l, i) => (i < fmEnd ? "" : l));
  let fence = null;
  for (let i = fmEnd; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const close = /^ {0,3}(`+|~+)[ \t]*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      prose[i] = "";
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open && !(open[1][0] === "`" && open[2].includes("`"))) { fence = open[1]; prose[i] = ""; continue; }
    prose[i] = blankInlineCode(line);
  }
  return { fm, fmEnd, prose: prose.join("\n") };
}

function blankInlineCode(line) {
  let out = "", i = 0;
  while (i < line.length) {
    if (line[i] === "\\" && line[i + 1] === "`") { out += "\\`"; i += 2; continue; }
    if (line[i] !== "`") { out += line[i++]; continue; }
    const run = /^`+/.exec(line.slice(i))[0];
    let j = i + run.length, end = -1;
    while (j < line.length) {
      const next = line.indexOf("`", j);
      if (next === -1) break;
      const close = /^`+/.exec(line.slice(next))[0];
      if (close.length === run.length) { end = next; break; }
      j = next + close.length;
    }
    if (end === -1) { out += run; i += run.length; continue; } // an unmatched run is literal backticks
    out += " ".repeat(end + run.length - i);
    i = end + run.length;
  }
  return out;
}

// ---- pages ------------------------------------------------------------------

/** The frontmatter's plain key: value lines, as key -> { value, line }, a quoted value unquoted; `add` hears each line it cannot read. */
function readFrontmatter(fm, add = () => {}) {
  const seen = new Map();
  fm.forEach((line, i) => {
    if (!line.trim() || line.trimStart().startsWith("#")) return;
    const m = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/.exec(line);
    if (!m) { add(i + 2, "frontmatter holds plain key: value lines only; write each value on its key's line"); return; }
    let value = m[2].trim();
    if (/^[|>]/.test(value)) { add(i + 2, `frontmatter ${m[1]} is a block scalar; write the value as a plain string on the same line`); return; }
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    seen.set(m[1], { value, line: i + 2 });
  });
  return seen;
}

function lintFrontmatter(fm, add) {
  if (!fm) { add(1, "the page has no frontmatter; open it with ---, a title: line, a description: line, and ---"); return; }
  const seen = readFrontmatter(fm, add);
  const tags = seen.get("tags");
  if (tags) { const problem = tagsProblem(tags.value); if (problem) add(tags.line, problem); }
  for (const key of ["title", "description"]) {
    const got = seen.get(key);
    if (!got) add(1, `frontmatter has no ${key}; every page carries a non-empty title and description`);
    else if (!got.value.trim()) add(got.line, `frontmatter ${key} is empty; write one`);
  }
}

/** What is wrong with a frontmatter tags value as written on its line, or null when the site takes it. */
export function tagsProblem(value) {
  const m = /^\[(.*)\]$/.exec(value.trim());
  if (!m) return `frontmatter tags is not a flow list; write tags: [one, two, three] on the one line, ${TAGS_MIN} to ${TAGS_MAX} items`;
  const items = m[1].split(",").map((t) => t.trim().replace(/^(["'])(.*)\1$/, "$2"));
  if (items.length === 1 && items[0] === "") items.pop();
  if (items.length < TAGS_MIN || items.length > TAGS_MAX) return `frontmatter tags holds ${items.length}; the site takes three to seven`;
  const bad = items.find((t) => !TAG.test(t));
  if (bad !== undefined) return `tag ${JSON.stringify(bad)} is not lowercase letters and digits joined by single hyphens; write ${JSON.stringify(bad.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "a-tag")}`;
  const twice = items.find((t, i) => items.indexOf(t) !== i);
  if (twice) return `tag ${twice} is listed twice; keep one`;
  return null;
}

/** Check a link target (markdown link, reference definition, or Card href) from a page. */
function lintLink(href, ctx, line, add) {
  if (!href || href.startsWith("#") || /^https:\/\//i.test(href) || /^mailto:/i.test(href)) return;
  if (/^http:\/\//i.test(href)) { add(line, `${href} is http:; write the https: URL`); return; }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) { add(line, `${href} is not a link the site takes; write an https: URL, a mailto:, a #hash, or a relative path to an .mdx page`); return; }
  if (href.startsWith("/")) { add(line, `${href} is a site path; write a relative path to the .mdx page (./page.mdx) and the site turns it into its URL`); return; }
  const bare = href.split("#")[0].split("?")[0];
  const hash = href.slice(bare.length);
  let decoded = bare;
  try { decoded = decodeURI(bare); } catch { /* a stray %: take the path as written */ }
  const target = path.resolve(path.dirname(ctx.file), decoded);
  if (!inside(ctx.docs, target)) {
    const repoPath = posix(path.relative(ctx.root, target));
    const url = inside(ctx.root, target) ? `${REPO_URL}/${repoPath}` : `${REPO_URL}/<path>`;
    add(line, `${href} leaves docs/, which the site does not publish; write the absolute GitHub URL (${url}${hash})`);
    return;
  }
  if (path.extname(target) !== ".mdx") {
    if (isFile(`${target}.mdx`)) add(line, `${href} names a page without its extension; write ${bare.replace(/\/$/, "")}.mdx${hash}`);
    else add(line, `${href} is not an .mdx page; a relative link names a page under docs/ with its .mdx extension`);
    return;
  }
  if (!isFile(target)) add(line, `${href} resolves to no page; fix the path or write the page`);
}

/** Read one tag at offset i of the prose (it starts with `<` and names a component). Returns its end and what it says. */
function readTag(s, i) {
  const closing = s[i + 1] === "/";
  const name = /^[A-Za-z][\w.]*/.exec(s.slice(i + (closing ? 2 : 1)))?.[0];
  let j = i + (closing ? 2 : 1) + name.length;
  const attrs = [], problems = [];
  while (j < s.length) {
    while (/\s/.test(s[j] ?? "")) j++;
    if (s.startsWith("/>", j)) return { end: j + 2, name, closing, self: true, attrs, problems };
    if (s[j] === ">") return { end: j + 1, name, closing, self: false, attrs, problems };
    if (j >= s.length) break;
    if (s[j] === "{") { const k = skipBraces(s, j); problems.push({ at: j, text: `an expression attribute ${s.slice(j, k)} needs braces, which the site does not compile; write name="value"` }); j = k; continue; }
    const an = /^[A-Za-z_:][\w:.-]*/.exec(s.slice(j))?.[0];
    if (!an) { problems.push({ at: j, text: `<${name}> holds ${JSON.stringify(s[j])} where an attribute belongs; write name="value"` }); j++; continue; }
    const at = j;
    j += an.length;
    while (/[ \t]/.test(s[j] ?? "")) j++;
    if (s[j] !== "=") { attrs.push({ name: an, value: null, at }); continue; }
    j++;
    while (/[ \t]/.test(s[j] ?? "")) j++;
    const q = s[j];
    if (q === '"' || q === "'") {
      const close = s.indexOf(q, j + 1);
      if (close === -1) { j = s.length; break; }
      attrs.push({ name: an, value: s.slice(j + 1, close), at });
      j = close + 1;
    } else if (q === "{") {
      const k = skipBraces(s, j);
      attrs.push({ name: an, value: undefined, at, expr: s.slice(j, k) });
      j = k;
    } else attrs.push({ name: an, value: undefined, at, expr: "" });
  }
  return { end: s.length, name, closing, self: false, attrs, problems, open: true };
}

function skipBraces(s, j) {
  let depth = 0;
  for (; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return j + 1;
  }
  return s.length;
}

function lintAttrs(tag, ctx, lineOf, add) {
  const spec = COMPONENTS[tag.name];
  for (const p of tag.problems) add(lineOf(p.at), p.text);
  const names = new Set();
  for (const a of tag.attrs) {
    const line = lineOf(a.at);
    names.add(a.name);
    if (a.name === "icon") { add(line, `<${tag.name}> takes no icon; the site sets icons, so drop the attribute`); continue; }
    if (tag.name === "Tabs" && a.name === "items") { add(line, '<Tabs> takes no items= (it needs braces); write each tab as <Tab title="...">...</Tab> inside <Tabs>'); continue; }
    if (!(a.name in spec)) {
      const takes = Object.keys(spec);
      add(line, `<${tag.name}> takes no ${a.name}; ${takes.length ? `it takes ${takes.join(", ")}` : "it takes no attributes"}`);
      continue;
    }
    const kind = spec[a.name];
    if (a.expr !== undefined) { add(line, `<${tag.name} ${a.name}=${a.expr || "..."}> is not a string; write ${a.name}="value", never braces`); continue; }
    if (kind === BARE) { if (a.value !== null) add(line, `<${tag.name}> ${a.name} is a bare boolean; write ${a.name} alone`); continue; }
    if (a.value === null) { add(line, `<${tag.name}> ${a.name} needs a value; write ${a.name}="..."`); continue; }
    if (Array.isArray(kind) && !kind.includes(a.value)) add(line, `<${tag.name} ${a.name}="${a.value}"> is not one the site knows; write one of ${kind.join(", ")}`);
  }
  const line = lineOf(tag.start);
  for (const req of REQUIRED[tag.name] ?? []) if (!names.has(req)) add(line, `<${tag.name}> needs ${req}="..."`);
  const href = tag.attrs.find((a) => a.name === "href" && typeof a.value === "string");
  if (tag.name === "Card" && href) lintLink(href.value, ctx, lineOf(href.at), add);
  const src = tag.attrs.find((a) => a.name === "src" && typeof a.value === "string");
  if (tag.name === "Figure" && src) lintFigureSrc(src.value, ctx, lineOf(src.at), add);
}

function lintFigureSrc(src, ctx, line, add) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("/")) { add(line, `<Figure src="${src}"> is not relative; write a path from this page to a file under docs/assets/`); return; }
  const target = path.resolve(path.dirname(ctx.file), src);
  if (!inside(ctx.assets, target)) { add(line, `<Figure src="${src}"> is outside docs/assets/; every picture lives there`); return; }
  const rel = posix(path.relative(ctx.root, target));
  if (isDarkName(rel)) { add(line, `<Figure src="${src}"> names the dark file; name the light one and the site finds ${path.posix.basename(rel)} beside it`); return; }
  if (!isFile(target)) { add(line, `<Figure src="${src}"> is not on disk (${rel}); fix the path or add the file`); return; }
  ctx.referenced.add(rel);
  ctx.referenced.add(darkSibling(rel));
}

/** Every finding in one page. */
function lintPage(file, ctx, add) {
  const text = readText(file);
  text.split("\n").forEach((line, i) => {
    if (line.includes("—")) add(i + 1, "an em-dash; write a comma, a colon, or two sentences");
    if (/\p{Extended_Pictographic}/u.test(line)) add(i + 1, "an emoji; say it in words");
  });
  const { fm, fmEnd, prose } = tokenize(text);
  lintFrontmatter(fm, add);
  // A placeholder holds its sentence and nothing else: it is written over, never added to.
  const body = text.split("\n").slice(fmEnd);
  const said = body.findIndex((l) => l.includes(PLACEHOLDER));
  if (said !== -1 && body.join("\n").trim() !== PLACEHOLDER) add(fmEnd + said + 1, `a placeholder with more beside it; a page that says "${PLACEHOLDER}" holds nothing else, so write over the placeholder and drop the sentence`);

  const starts = [0];
  for (let i = 0; i < prose.length; i++) if (prose[i] === "\n") starts.push(i + 1);
  const lineOf = (offset) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; } return lo + 1; };

  prose.split("\n").forEach((line, i) => {
    const n = i + 1;
    const lead = /^\s*(import|export)\s/.exec(line);
    if (lead) add(n, `an ${lead[1]} line; the site provides every component without import, and a page exports nothing`);
    for (const m of line.matchAll(/!\[[^\]]*\]\([^)]*\)/g)) add(n, `${m[0]} is a markdown image; write <Figure src="..." alt="..." /> with the light file under docs/assets/`);
    for (const m of line.matchAll(/(?<![!\\])\[[^\]]*\]\(\s*<?([^)\s>]*)>?(?:\s+["'][^)]*["'])?\s*\)/g)) lintLink(m[1], ctx, n, add);
    const def = /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)>?/.exec(line);
    if (def) lintLink(def[1], ctx, n, add);
  });

  const stack = [];
  for (let i = 0; i < prose.length; i++) {
    const c = prose[i]; // a backslash escape does not count: the contract allows no brace and no bare < outside code
    if (c === "{" || c === "}") { add(lineOf(i), `a brace (${c}) outside code; the site reads braces as code, so put it in \`code\` or reword`); continue; }
    if (c !== "<") continue;
    const rest = prose.slice(i);
    if (rest.startsWith("<!--")) {
      add(lineOf(i), "an HTML comment; MDX does not take <!-- -->, so delete it or say it in the text");
      const end = prose.indexOf("-->", i);
      i = end === -1 ? prose.length : end + 2;
      continue;
    }
    const auto = /^<([a-z][a-z0-9+.-]*:[^\s<>]*)>/i.exec(rest);
    if (auto) { add(lineOf(i), `<${auto[1]}> is an autolink; write [text](${auto[1]})`); i += auto[0].length - 1; continue; }
    const tagName = /^<\/?([A-Za-z][\w.]*)/.exec(rest)?.[1];
    if (!tagName) { add(lineOf(i), "a bare < in prose; write &lt; or put it in `code`"); continue; }
    if (!/^[A-Z]/.test(tagName)) {
      add(lineOf(i), `<${tagName}> is raw HTML or a lowercase tag; the site takes only its components (${Object.keys(COMPONENTS).join(", ")}): use one, or markdown`);
      const end = prose.indexOf(">", i);
      i = end === -1 ? prose.length : end;
      continue;
    }
    if (!(tagName in COMPONENTS)) {
      add(lineOf(i), `<${tagName}> is not a component the site provides; use one of ${Object.keys(COMPONENTS).join(", ")}`);
      const end = prose.indexOf(">", i);
      i = end === -1 ? prose.length : end;
      continue;
    }
    const tag = { ...readTag(prose, i), start: i };
    const line = lineOf(i);
    if (tag.open) add(line, `<${tag.name}> never ends; close it with > or />`);
    if (tag.closing) {
      if (stack.at(-1)?.name === tag.name) stack.pop();
      else if (stack.some((o) => o.name === tag.name)) {
        add(line, `</${tag.name}> closes while <${stack.at(-1).name}> (line ${stack.at(-1).line}) is still open; close the inner tag first`);
        while (stack.at(-1).name !== tag.name) stack.pop();
        stack.pop();
      } else add(line, `</${tag.name}> closes a tag that is not open; delete it or open <${tag.name}> before it`);
    } else {
      lintAttrs(tag, ctx, lineOf, add);
      if (!tag.self) stack.push({ name: tag.name, line });
    }
    i = tag.end - 1;
  }
  for (const o of stack) add(o.line, `<${o.name}> is never closed; add </${o.name}> or write <${o.name} />`);
}

// ---- meta.json --------------------------------------------------------------

const SPECIAL_PAGE = [/^\.\.\.$/, /^z\.\.\.a$/, /^---.*---$/, /^\[[^\]]*\]\([^)]*\)$/, /^external:\[[^\]]*\]\([^)]*\)$/, /^!.+$/];

function lintMeta(file, add) {
  const text = readText(file);
  const lineOf = (needle) => { const i = text.split("\n").findIndex((l) => l.includes(needle)); return i === -1 ? 1 : i + 1; };
  let meta;
  try { meta = JSON.parse(text); } catch (e) { add(1, `meta.json does not parse (${e.message})`); return; }
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) { add(1, 'meta.json is not an object; write { "title": "...", "pages": [...] }'); return; }
  for (const key of Object.keys(meta)) {
    if (META_KEYS.has(key)) continue;
    const why = key === "root" ? "the site sets root itself" : key === "icon" ? "the site sets icons" : "it holds title, pages, and an optional description, defaultOpen, and collapsible";
    add(lineOf(`"${key}"`), `meta.json takes no ${key} key; ${why}, so drop it`);
  }
  if (typeof meta.title !== "string" || !meta.title.trim()) add(lineOf('"title"'), 'meta.json needs a "title" string');
  if (meta.description !== undefined && typeof meta.description !== "string") add(lineOf('"description"'), 'meta.json "description" is a string');
  for (const key of META_BOOLEANS) if (meta[key] !== undefined && typeof meta[key] !== "boolean") add(lineOf(`"${key}"`), `meta.json "${key}" is a boolean; write true or false, unquoted`);
  if (!Array.isArray(meta.pages) || meta.pages.some((p) => typeof p !== "string")) { add(meta.pages === undefined ? 1 : lineOf('"pages"'), 'meta.json needs "pages", an array of strings: page and folder names in reading order'); return; }
  const folder = path.dirname(file);
  for (const entry of meta.pages) {
    if (SPECIAL_PAGE.some((re) => re.test(entry))) continue;
    const rest = /^\.\.\.(.+)$/.exec(entry);
    const name = rest ? rest[1] : entry;
    const ok = rest ? isDir(path.join(folder, name)) : isFile(path.join(folder, `${name}.mdx`)) || isDir(path.join(folder, name));
    if (!ok) add(lineOf(JSON.stringify(entry)), `pages lists ${entry}, but there is no ${rest ? `folder ${name}` : `${name}.mdx or folder ${name}`} beside this meta.json`);
  }
}

// ---- what each meta.json lists ----------------------------------------------
// The sidebar follows meta.json, not the folder, so a page or folder its
// parent does not list is a page nobody finds. The generator writes its own
// meta.json under docs/reference/, so that folder is its, not this check's.

const GENERATED = `${DOCS}/reference`;
const REST = new Set(["...", "z...a"]);

/** The pages array of a meta.json, or null when it does not parse (lintMeta says why). */
function metaPages(file) {
  try { const m = JSON.parse(readText(file)); return Array.isArray(m?.pages) ? m.pages.filter((p) => typeof p === "string") : null; } catch { return null; }
}

/** Whether a pages array shows `name`: by name, by a rest entry, by `...name`, or hidden on purpose by `!name`. */
const lists = (pages, name) => pages.some((p) => REST.has(p) || p === name || p === `...${name}` || p === `!${name}`);

function lintListing(ctx, pages, metas, addAt) {
  const rel = (p) => posix(path.relative(ctx.root, p));
  const generated = (dir) => { const r = rel(dir); return r === GENERATED || r.startsWith(`${GENERATED}/`); };
  const metaOf = new Map(metas.map((m) => [path.dirname(m), m]));
  const noMeta = new Set();
  for (const page of pages) {
    const folder = path.dirname(page);
    if (generated(folder)) continue;
    const meta = metaOf.get(folder);
    if (!meta) {
      if (!noMeta.has(folder)) addAt(page)(1, `${rel(folder)}/ holds pages and no meta.json; add ${rel(folder)}/meta.json with a "title" and "pages" listing them in reading order`);
      noMeta.add(folder);
      continue;
    }
    const listed = metaPages(meta), name = path.basename(page, ".mdx");
    if (listed && !lists(listed, name)) addAt(page)(1, `${rel(meta)} does not list this page; add "${name}" to its pages, where it falls in reading order`);
  }
  for (const meta of metas) {
    const folder = path.dirname(meta), parent = metaOf.get(path.dirname(folder));
    if (folder === ctx.docs || !parent || generated(folder)) continue;
    const listed = metaPages(parent), name = path.basename(folder);
    if (listed && !lists(listed, name)) addAt(meta)(1, `${rel(parent)} does not list this folder; add "${name}" to its pages, where it falls in reading order`);
  }
}

// ---- links to the site ------------------------------------------------------
// Outside docs/, a reader reaches a page by its URL on the site: the page's
// path under docs/ without .mdx, a folder's index.mdx as the folder, and
// docs/index.mdx as the base (DOCS_SITE in scripts/lib.mjs). So every such
// link names a page that exists here, or it is dead the day the site builds.

const PLUGIN_HOME = `plugins/${AREA_PLUGIN}`;
/** The files outside docs/ whose site links are checked: the front pages, the hub, the manifest, and the plugin's markdown bar its history. */
function siteLinkers(root) {
  const plugin = path.join(root, PLUGIN_HOME);
  const md = isDir(plugin) ? walk(plugin).map(posix).filter((f) => f.endsWith(".md")).map((f) => `${PLUGIN_HOME}/${f}`).filter((f) => !isHistory(f)).sort() : [];
  return ["README.md", "CONTRIBUTING.md", "AGENTS.md", `${PLUGIN_HOME}/.claude-plugin/plugin.json`, ...md].filter((f) => isFile(path.join(root, f)));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The base, not run on into a longer name, then the run of URL characters after it.
const SITE_URL = new RegExp(`${escapeRe(DOCS_SITE)}(?![\\w-])[^\\s"'()<>\\[\\]\`]*`, "g");

/** What a URL on the site names under docs/: `{ pages }`, the files it may be, or `{ want }`, the form to write instead. */
export function sitePage(url) {
  const bare = url.slice(DOCS_SITE.length).split("#")[0].split("?")[0];
  if (bare.endsWith("/")) return { want: `${DOCS_SITE}${bare.replace(/\/+$/, "")}` };
  if (!bare) return { pages: [`${DOCS}/index.mdx`] };
  return { pages: [`${DOCS}${bare}.mdx`, `${DOCS}${bare}/index.mdx`] };
}

function lintSiteLinks(root, addAt) {
  for (const rel of siteLinkers(root)) {
    const add = addAt(path.join(root, rel));
    readText(path.join(root, rel)).split("\n").forEach((line, i) => {
      for (const m of line.matchAll(SITE_URL)) {
        if ("<{".includes(line[m.index + m[0].length] || " ")) continue; // runs into a placeholder: a pattern, not a link
        const url = m[0].replace(/[.,;:!?*_]+$/, ""); // the sentence's punctuation, not the URL's
        const got = sitePage(url);
        if (got.want) add(i + 1, `${url} ends in a slash, a trailing slash the site does not serve; write ${got.want}`);
        else if (!got.pages.some((p) => isFile(path.join(root, p)))) add(i + 1, `${url} names no page: looked for ${got.pages.join(" and ")}; fix the link or write the page`);
      }
    });
  }
}

// ---- the tree ---------------------------------------------------------------

/** Every finding under root/docs/: [{ file, line, message }], repo-relative posix paths, 1-based lines. */
export function lintDocs(root) {
  root = path.resolve(root);
  const docs = path.join(root, DOCS);
  const findings = [];
  if (!isDir(docs)) return findings;
  const ctx = { root, docs, assets: path.join(docs, ASSETS), referenced: new Set(), file: null };
  const assets = [], pages = [], metas = [];
  const relOf = (p) => posix(path.relative(root, p));
  const addAt = (file) => (line, message) => findings.push({ file: relOf(file), line, message });

  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) { addAt(full)(1, "a symlink; the site copies docs/ as files, so put the file itself here"); continue; }
      if (e.isDirectory()) { walk(full); continue; }
      if (inside(ctx.assets, full)) assets.push(full);
      else if (e.name === "meta.json") metas.push(full);
      else if (e.name.endsWith(".mdx")) pages.push(full);
      else addAt(full)(1, `docs/ holds .mdx pages, meta.json files, and assets/ only; ${e.name.endsWith(".md") ? `rename it ${e.name}x and keep it to the MDX the site takes` : "move it under docs/assets/ or out of docs/"}`);
    }
  })(docs);

  for (const meta of metas) lintMeta(meta, addAt(meta));
  lintListing(ctx, pages, metas, addAt);
  for (const page of pages) { ctx.file = page; lintPage(page, ctx, addAt(page)); }
  const README_ASSETS = readmeAssets(root); // the banner and the front page's figures: the root README's, not a page's
  for (const asset of assets) {
    const rel = relOf(asset);
    if (!ctx.referenced.has(rel) && !README_ASSETS.has(rel)) addAt(asset)(1, "no Figure shows this file (as its src, or the dark sibling of one); add a Figure for it or delete it");
  }
  lintSiteLinks(root, addAt);
  return findings.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

// ---- figure sources ---------------------------------------------------------
// The site does not only show a figure's GIF: where this repo has the figure's
// source, it fetches it at the same commit and renders the component live. So
// three things about the sources are the site's to rely on, and are held here:
// a GIF under docs/assets/ has a source folder of its own name, found through
// `figuresDir` in .agents/picture-this.json; a source imports only `react`, the
// packages the kit's 3D tier is drawn with, and files inside that folder, since
// the site bundles nothing else; and nothing in a source reads a timer, a random number, or the wall clock, since a figure is
// drawn as a function of its clock and must draw the same frame twice.

const PICTURE_THIS = ".agents/picture-this.json";
/** GIFs the site keeps as a picture, by stem: the worked example is drawn from the plugin's own study, and has no source here. */
export const STILL_ONLY = new Set(["iso-flow"]);
/**
 * What a figure source may import besides files in the figures folder: React,
 * and what the kit's 3D tier is drawn with. Each is a whole specifier, never a
 * prefix, and the site allows the same list: change both together.
 */
export const FIGURE_PACKAGES = new Set(["react", "three", "three/addons/loaders/SVGLoader.js", "@react-three/fiber", "@react-three/drei"]);
/** What the kit's 3D tier alone may import too: it hands its canvas to the stage through a portal. */
export const THREE_TIER_PACKAGES = new Set(["react-dom"]);
const THREE_TIER = "kit/three/";
const FIGURE_SOURCE = /\.(?:tsx?|jsx?|mjs|cjs)$/;
// What a relative import may resolve to: the file as written, a module by its extension, or a folder's index.
const RESOLVES = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css", "/index.ts", "/index.tsx", "/index.js"];
// A specifier, wherever a module names one: import (with or without bindings), export from, import() and require().
const SPECIFIERS = [
  /\bimport\s+(?:type\s+)?(?:[\w$*\s{},]+?\s+from\s+)?(["'])([^"'\n]+)\1/g,
  /\bexport\s+(?:type\s+)?[\w$*\s{},]+?\s+from\s+(["'])([^"'\n]+)\1/g,
  /\b(?:import|require)\s*\(\s*(["'])([^"'\n]+)\1\s*\)/g,
];
// What makes a frame depend on when it is drawn, or on chance.
const UNCLOCKED = [
  [/\bsetTimeout\b/g, "setTimeout"], [/\bsetInterval\b/g, "setInterval"], [/\bMath\.random\b/g, "Math.random"],
  [/\bDate\.now\b/g, "Date.now"], [/\bnew\s+Date\b/g, "new Date"], [/\bperformance\.now\b/g, "performance.now"],
  [/\bcrypto\.(?:randomUUID|getRandomValues)\b/g, null],
];
/** Source text with its comments blanked to spaces, newlines kept, so a name in a comment is not a call and lines still line up. */
const withoutComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
  .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, lead) => lead + " ".repeat(m.length - lead.length));
const lineAt = (text, index) => text.slice(0, index).split("\n").length;

/** Every finding about the figure sources: [{ file, line, message }]. Nothing where the repo shows no figure GIF and keeps no figures folder. */
export function lintFigureSources(root) {
  root = path.resolve(root);
  const findings = [];
  const add = (file, line, message) => findings.push({ file, line, message });
  const assets = path.join(root, DOCS, ASSETS);
  const gifs = isDir(assets) ? walk(assets).map(posix).filter((f) => f.endsWith(".gif") && !isDarkName(f)).sort() : [];
  const config = path.join(root, PICTURE_THIS);

  let figuresDir = null;
  if (isFile(config)) {
    let named;
    try { named = JSON.parse(readText(config)).figuresDir; } catch { named = undefined; }
    if (typeof named !== "string" || !named.trim()) {
      if (gifs.length) add(PICTURE_THIS, 1, "has no figuresDir; the site finds each figure's source through it, so name the folder (\"figuresDir\": \".agents/picture-this/figures\")");
    } else if (!isDir(path.join(root, named))) add(PICTURE_THIS, 1, `figuresDir names ${named}, which is no folder; name the folder the figure sources are in`);
    else figuresDir = named.replace(/\/+$/, "");
  } else if (gifs.length) add(PICTURE_THIS, 1, "is missing; the site finds each figure's source through its figuresDir, so keep the file");
  if (!figuresDir) return findings;

  // A GIF's source is the folder of its own name: the site looks nowhere else.
  for (const gif of gifs) {
    const stem = path.posix.basename(gif, ".gif");
    if (STILL_ONLY.has(stem)) continue;
    const source = `${figuresDir}/${stem}/figure.tsx`;
    if (!isFile(path.join(root, source))) add(`${DOCS}/${ASSETS}/${gif}`, 1, `has no source: the site draws a figure from ${source}; name the figure's folder for its GIF, or list ${stem} in STILL_ONLY in scripts/docs-lint.mjs if it is a picture only`);
  }

  const home = path.join(root, figuresDir);
  for (const rel of walk(home).map(posix).filter((f) => FIGURE_SOURCE.test(f)).sort()) {
    const file = `${figuresDir}/${rel}`;
    const text = readText(path.join(home, rel));
    const seen = new Set();
    for (const pattern of SPECIFIERS) for (const m of text.matchAll(pattern)) {
      const at = m.index + m[0].lastIndexOf(m[2]);
      if (seen.has(at)) continue;
      seen.add(at);
      const spec = m[2], line = lineAt(text, at);
      if (FIGURE_PACKAGES.has(spec) || (rel.startsWith(THREE_TIER) && THREE_TIER_PACKAGES.has(spec))) continue;
      if (!spec.startsWith(".")) { add(file, line, `imports "${spec}": a figure source imports only react, the packages the kit's 3D tier uses, and files in the figures folder, which is all the site bundles; draw it with the kit, or copy what it needs in`); continue; }
      const target = path.resolve(path.dirname(path.join(home, rel)), spec);
      if (!inside(home, target)) add(file, line, `imports "${spec}", which leaves the figures folder; the site fetches that folder alone, so keep what a figure needs inside it`);
      else if (!RESOLVES.some((ext) => isFile(target + ext))) add(file, line, `imports "${spec}", which names no file in the figures folder`);
    }
    const code = withoutComments(text);
    for (const [pattern, name] of UNCLOCKED) for (const m of code.matchAll(pattern)) {
      add(file, lineAt(code, m.index), `calls ${name ?? m[0]}: a figure is drawn as a function of its clock, so the same frame is the same picture; read the time from the kit's clock (useFigure) and derive anything else from it`);
    }
  }
  return findings.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

// ---- the style profile ------------------------------------------------------
// The writing profile's mechanical rules, held page by page. Not the contract:
// the site compiles a page that breaks them, but the gate runs them on every
// page and fails a firm finding. Two checks guess (heading case, a numbered
// list that reads as a procedure), so their findings carry `heuristic: true`
// and are notes: printed, never failed. Each check is a pure function of one
// parsed page, returning [{ line, message, heuristic? }]; its threshold is a
// named constant.

export const DESCRIPTION_MIN = 55, DESCRIPTION_MAX = 75;
export const TITLE_MAX_WORDS = 5;
export const OPENING_MIN_WORDS = 40, OPENING_MAX_WORDS = 110;
const OPENING_BANNED_STARTS = ["This page", "This guide", "In this", "Here"];
export const DEEPEST_HEADING = 3;
/** A page longer than this, in words of prose, has at least one H2. */
export const H2_AFTER_WORDS = 150;
/** Capitalised words after a heading's first that make it read as title case. */
export const TITLE_CASE_CAPITALS = 2;
const BANNED_HEADINGS = ["overview", "summary", "conclusion", "install", "see also"];
const HOW_IT_WORKS = "how it works";
export const PAGE_MAX_LINES = 120, PARAGRAPH_MAX_WORDS = 120;
export const ALT_MIN_WORDS = 8;
const CALLOUT_LABELS = ["note", "warning", "important", "tip", "info"];
export const CALLOUTS_MAX = 2;
const LINK_TEXT_BANNED = ["here", "this page", "this"];
/** A numbered list this long, most of whose items open on a bold sentence, reads as a procedure. */
export const PROCEDURE_MIN_ITEMS = 3;

// The changelog page is the plugin's CHANGELOG.md carried over, and keeps what
// it says like the changelog: its length, its words, and its headings are its
// releases', so it is exempt from the length, words, H2-count and heading-case rules.
const KEEPS_WHAT_IT_SAYS = new Set([`${DOCS}/reference/changelog.mdx`]);
// The known-limits pages that hold numbered measured findings. Each numbered
// item there is one finding: its claim in bold, then the run that showed it,
// which is a record, not a step to carry out, and is not split without
// splitting the measurement. So their numbered items are exempt from the
// procedure check and the list-item word cap, and nothing else on them is.
const MEASURED_FINDINGS = new Set([`${DOCS}/known-limits/one-plugin-cutover.mdx`, `${DOCS}/known-limits/plan-gate.mdx`]);
const isNumbered = (u) => u.kind === "list" && /^\s*\d+[.)]\s/.test(u.text);

const wordsOf = (s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const unquoted = (s) => s.replace(/"[^"]*"|“[^”]*”/g, (m) => " ".repeat(m.length));

/** One page read for the profile: its frontmatter, and each body line's kind, code blanked. */
function readProfilePage(file, text) {
  const { fm, fmEnd, prose } = tokenize(text);
  const raw = text.split("\n"), plain = prose.split("\n");
  const kinds = raw.map(() => "frontmatter"), fences = [];
  let fence = null, inTag = false;
  for (let i = fmEnd; i < raw.length; i++) {
    const line = raw[i];
    if (fence) {
      const close = /^ {0,3}(`+|~+)[ \t]*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      kinds[i] = "code";
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open && !(open[1][0] === "`" && open[2].includes("`"))) { fence = open[1]; kinds[i] = "fence"; fences.push({ line: i + 1, info: open[2].trim() }); continue; }
    const p = plain[i];
    if (inTag) { kinds[i] = "tag"; if (p.includes(">")) inTag = false; continue; }
    if (!p.trim()) kinds[i] = "blank";
    else if (/^ {0,3}#{1,6}(\s|$)/.test(p)) kinds[i] = "heading";
    else if (/^\s*<\/?[A-Za-z]/.test(p)) { kinds[i] = "tag"; if (/^\s*<[A-Za-z][\w.]*(?![^>]*>)/.test(p)) inTag = true; }
    else if (/^\s*([-*+]|\d+[.)])\s/.test(p)) kinds[i] = "list";
    else if (/^\s*\|/.test(p)) kinds[i] = "table";
    else if (/^\s*>/.test(p)) kinds[i] = "quote";
    else kinds[i] = "text";
  }
  // Units: a paragraph, a list item, or a table row, with the text lines that run on after it.
  const units = [];
  for (let i = fmEnd; i < raw.length; i++) {
    const kind = kinds[i];
    if (!["text", "list", "table", "quote"].includes(kind)) continue;
    let j = i + 1;
    while (j < raw.length && kinds[j] === "text") j++;
    units.push({ kind, line: i + 1, end: j, text: plain.slice(i, j).join(" ") });
    i = j - 1;
  }
  const meta = fm ? readFrontmatter(fm) : new Map();
  const starts = [0];
  for (let i = 0; i < prose.length; i++) if (prose[i] === "\n") starts.push(i + 1);
  const lineOf = (offset) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; } return lo + 1; };
  const tags = [];
  for (const m of prose.matchAll(/<\/?(Figure|Callout|Cards)\b/g)) {
    const tag = readTag(prose, m.index);
    tags.push({ ...tag, start: m.index, line: lineOf(m.index), attr: (n) => tag.attrs.find((a) => a.name === n)?.value });
  }
  return { file, base: path.posix.basename(file), raw, plain, kinds, fences, units, meta, tags, prose, fmEnd, hasFm: !!fm,
    headings: raw.flatMap((_, i) => { const m = kinds[i] === "heading" && /^ {0,3}(#{1,6})\s*(.*?)\s*#*\s*$/.exec(plain[i]); return m ? [{ line: i + 1, level: m[1].length, text: m[2] }] : []; }),
    keeps: KEEPS_WHAT_IT_SAYS.has(file), measured: MEASURED_FINDINGS.has(file) };
}

/** 1. The description: one sentence ending in a period, DESCRIPTION_MIN to DESCRIPTION_MAX characters. */
function checkDescription(page) {
  const d = page.meta.get("description");
  if (!d) return [{ line: 1, message: "the page has no description; write one line of 55 to 75 characters ending in a period" }];
  const out = [], n = d.value.length;
  if (n < DESCRIPTION_MIN || n > DESCRIPTION_MAX) out.push({ line: d.line, message: `the description is ${n} characters; write ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX}: what the reader will do, or what the page holds` });
  if (!d.value.endsWith(".")) out.push({ line: d.line, message: "the description does not end with a period; end it with one" });
  if (/[.!?]\s+\S/.test(d.value.replace(/\.$/, ""))) out.push({ line: d.line, message: "the description is more than one sentence; make it one" });
  return out;
}

/** 2. The title: one to TITLE_MAX_WORDS words. */
function checkTitle(page) {
  const t = page.meta.get("title");
  if (!t) return [];
  const n = wordsOf(t.value).length;
  return n > TITLE_MAX_WORDS ? [{ line: t.line, message: `the title is ${n} words; write one to five, a noun phrase or a gerund` }] : [];
}

/** 3. Tags: present, and the list the contract takes. */
function checkTags(page) {
  const t = page.meta.get("tags");
  if (!t) return [{ line: 1, message: `the page has no tags; add tags: [one, two, three] to the frontmatter, ${TAGS_MIN} to ${TAGS_MAX} lowercase hyphenated words` }];
  const problem = tagsProblem(t.value);
  return problem ? [{ line: t.line, message: problem }] : [];
}

/** 4. The opening: a prose paragraph straight under the frontmatter, OPENING_MIN_WORDS to OPENING_MAX_WORDS words, that does not describe the page. */
function checkOpening(page) {
  const i = page.kinds.findIndex((k, n) => n >= page.fmEnd && k !== "blank");
  if (i === -1) return [{ line: page.fmEnd + 1, message: "the page has no opening paragraph; write one that answers the page's question on its own" }];
  const kind = page.kinds[i], line = i + 1;
  if (kind !== "text") {
    const what = { heading: "a heading", tag: /^\s*<Figure\b/.test(page.plain[i]) ? "a figure" : "a component", list: "a list", table: "a table", quote: "a blockquote", fence: "a code fence" }[kind] ?? kind;
    return [{ line, message: `the opening is ${what}; open with a prose paragraph under the frontmatter, no heading above it` }];
  }
  const out = [], unit = page.units.find((u) => u.line === line);
  const n = wordsOf(unit.text).length;
  if (n < OPENING_MIN_WORDS || n > OPENING_MAX_WORDS) out.push({ line, message: `the opening is ${n} words; write ${OPENING_MIN_WORDS} to ${OPENING_MAX_WORDS}: name the thing, say what it does, and the one constraint that matters most` });
  const start = OPENING_BANNED_STARTS.find((s) => new RegExp(`^${s}\\b`).test(unit.text.trim()));
  if (start) out.push({ line, message: `the opening starts "${start}", which describes the page; start with the thing itself and what it does` });
  return out;
}

/** 5. Headings: no H1, nothing deeper than DEEPEST_HEADING, an H2 on a long page, sentence case. */
function checkHeadings(page) {
  const out = [];
  for (const h of page.headings) {
    if (h.level === 1) out.push({ line: h.line, message: "an H1 in the body; the frontmatter title is the page's title, so make this an H2" });
    else if (h.level > DEEPEST_HEADING) out.push({ line: h.line, message: `an H${h.level}; go no deeper than H3, and split the section or use a table` });
    if (page.keeps) continue;
    const caps = wordsOf(h.text).slice(1).filter((w) => /^[("'“]?[A-Z][a-z]/.test(w));
    if (caps.length >= TITLE_CASE_CAPITALS) out.push({ line: h.line, message: `check "${h.text}" is in sentence case: ${caps.join(", ")} keep a capital only if a product noun or UI label`, heuristic: true });
  }
  if (!page.keeps && !page.headings.some((h) => h.level === 2)) {
    const n = page.units.reduce((sum, u) => sum + wordsOf(u.text).length, 0);
    if (n > H2_AFTER_WORDS) out.push({ line: 1, message: `the page is ${n} words with no H2; break it into H2 sections` });
  }
  return out;
}

/** 6. The README habit's section names, and "How it works" as an H2 off its own page. */
function checkHeadingNames(page) {
  const title = (page.meta.get("title")?.value ?? "").trim().toLowerCase();
  return page.headings.flatMap((h) => {
    const name = h.text.replace(/[.:]+$/, "").trim().toLowerCase();
    if (BANNED_HEADINGS.includes(name)) return [{ line: h.line, message: `a heading named "${h.text}" is a README habit; name what the section says, or drop it (a page stops when its content does)` }];
    if (name === HOW_IT_WORKS && h.level === 2 && title !== HOW_IT_WORKS) return [{ line: h.line, message: `a heading named "${h.text}"; say what the mechanism is in the heading, or link to the How it works page` }];
    return [];
  });
}

/** 7. Length: at most PAGE_MAX_LINES non-blank lines, and no paragraph or list item over PARAGRAPH_MAX_WORDS words. */
function checkLength(page) {
  if (page.keeps) return [];
  const out = [], n = page.raw.filter((l) => l.trim()).length;
  if (n > PAGE_MAX_LINES) out.push({ line: 1, message: `the page is ${n} non-blank lines; keep it to ${PAGE_MAX_LINES}, and split it by purpose when it outgrows that` });
  for (const u of page.units) {
    if (u.kind !== "text" && u.kind !== "list") continue;
    if (page.measured && isNumbered(u)) continue;
    const w = wordsOf(u.text.replace(/^\s*([-*+]|\d+[.)])\s/, "")).length; // the marker is not a word
    if (w > PARAGRAPH_MAX_WORDS) out.push({ line: u.line, message: `a ${u.kind === "list" ? "list item" : "paragraph"} of ${w} words; keep one to ${PARAGRAPH_MAX_WORDS}, and break it at its second point` });
  }
  return out;
}

/** 8. One paragraph, list item, or table row per line. */
function checkOneLine(page) {
  const what = { text: "paragraph", list: "list item", table: "table row", quote: "blockquote" };
  return page.units.filter((u) => u.end > u.line) // end is the last line's number; a one-line unit ends where it starts
    .map((u) => ({ line: u.line, message: `a ${what[u.kind]} hard-wrapped over lines ${u.line} to ${u.end}; join it onto one line` }));
}

/** 9. Every code fence names its language. */
function checkFenceLanguage(page) {
  return page.fences.filter((f) => !f.info).map((f) => ({ line: f.line, message: "a code fence with no language; name one after the fence (bash, json, text)" }));
}

/** 10. Figures: a caption, and an alt of at least ALT_MIN_WORDS words that is not the caption. */
function checkFigures(page) {
  const out = [];
  for (const t of page.tags) {
    if (t.name !== "Figure" || t.closing) continue;
    const alt = (t.attr("alt") ?? "").trim(), caption = (t.attr("caption") ?? "").trim();
    if (!caption) out.push({ line: t.line, message: 'a Figure with no caption; add caption="..." saying what to notice' });
    const n = wordsOf(alt).length;
    if (n < ALT_MIN_WORDS) out.push({ line: t.line, message: `the Figure's alt is ${n} words; write at least eight, describing what is on screen so a reader who cannot see it could build the picture` });
    if (alt && caption && alt.toLowerCase() === caption.toLowerCase()) out.push({ line: t.line, message: "the Figure's alt repeats its caption; the alt describes what is shown, the caption what to notice" });
  }
  return out;
}

/** 11. Callouts: titled by their point, never a label; never two in a row; at most CALLOUTS_MAX a page. */
function checkCallouts(page) {
  const out = [], opens = [];
  let lastEnd = -1;
  for (const t of page.tags) {
    if (t.name !== "Callout") continue;
    if (t.closing) { lastEnd = t.end; continue; }
    const title = t.attr("title");
    if (title === undefined || title === null || !title.trim()) out.push({ line: t.line, message: "a Callout with no title; give it one that states the takeaway" });
    else if (CALLOUT_LABELS.includes(title.trim().toLowerCase())) out.push({ line: t.line, message: `a Callout titled "${title}", a label; make the title the takeaway itself ("There is no undo")` });
    if (lastEnd !== -1 && !page.prose.slice(lastEnd, t.start).trim()) out.push({ line: t.line, message: "two callouts in a row; keep the one that matters, or put prose between them" });
    opens.push(t);
    lastEnd = t.self ? t.end : -1;
  }
  if (opens.length > CALLOUTS_MAX) out.push({ line: opens[CALLOUTS_MAX].line, message: `${opens.length} callouts on a page; keep at most two, so each still reads as important` });
  return out;
}

/** 12. Cards navigate, so they sit only on an index page. */
function checkCards(page) {
  if (page.base === "index.mdx") return [];
  return page.tags.filter((t) => t.name === "Cards" && !t.closing).map((t) => ({ line: t.line, message: "Cards on a page that is not an index; Cards are navigation for an index.mdx, so write links or a table here" }));
}

/** 13. Words and marks outside code: no en-dash, "please", "Note:", "simply", "easy", exclamation mark, or link text that names nothing. */
function checkWords(page) {
  if (page.keeps) return [];
  const out = [];
  page.plain.forEach((p, i) => {
    if (!["text", "list", "table", "quote", "heading", "tag"].includes(page.kinds[i])) return;
    const line = i + 1, q = unquoted(p);
    if (p.includes("–")) out.push({ line, message: "an en-dash; write a colon, a comma, or two sentences (and to for a range)" });
    if (/\bplease\b/i.test(q)) out.push({ line, message: 'a "please"; state the instruction plainly' });
    if (/^\s*(?:[-*+]\s+|\d+[.)]\s+|>\s*)?(?:\*\*|_)?Note(?:\*\*|_)?:/.test(p)) out.push({ line, message: "a line starting Note:; say it in the sentence, or use a Callout titled with its point" });
    for (const m of q.matchAll(/\b(simply|easily|easy)\b/gi)) out.push({ line, message: `"${m[1]}" tells the reader a task is trivial; drop it and say what to do` });
    if (/!/.test(q.replace(/!\[/g, "  "))) out.push({ line, message: "an exclamation mark; end the sentence with a period (one inside quoted UI text is fine)" });
    for (const m of p.matchAll(/(?<![!\\])\[([^\]]*)\]\(/g)) {
      const text = m[1].trim();
      if (LINK_TEXT_BANNED.includes(text.toLowerCase()) || /^[\w./-]+\.mdx?$/i.test(text)) out.push({ line, message: `link text "${text}" names nothing; write the target page's title as the link text` });
    }
  });
  return out;
}

/** 14. A numbered list whose items mostly open on a bold sentence reads as a procedure (a heuristic, so a note). */
function checkProcedure(page) {
  if (page.measured) return []; // its numbered lists are measured findings, not steps
  const out = [];
  let run = [];
  const flush = () => {
    const bold = run.filter((u) => /^\s*\d+[.)]\s+\*\*[^*]*\.\*\*|^\s*\d+[.)]\s+\*\*[^*]+\*\*\./.test(u.text));
    if (run.length >= PROCEDURE_MIN_ITEMS && bold.length * 2 > run.length) out.push({ line: run[0].line, message: "check this numbered list: its items open on bold imperatives, so this reads as a procedure: use Steps", heuristic: true });
    run = [];
  };
  let prevEnd = -1;
  for (const u of page.units) {
    const ordered = u.kind === "list" && /^\s*\d+[.)]\s/.test(u.text);
    const adjacent = prevEnd !== -1 && page.kinds.slice(prevEnd, u.line - 1).every((k) => k === "blank");
    if (!ordered || (run.length && !adjacent)) flush();
    if (ordered) { run.push(u); prevEnd = u.end; }
  }
  flush();
  return out;
}

/** The profile's checks, by name, in the order the rules are stated. */
export const PROFILE_CHECKS = {
  description: checkDescription, title: checkTitle, tags: checkTags, opening: checkOpening, headings: checkHeadings,
  "heading-names": checkHeadingNames, length: checkLength, "one-line": checkOneLine, "fence-language": checkFenceLanguage,
  figures: checkFigures, callouts: checkCallouts, cards: checkCards, words: checkWords, procedure: checkProcedure,
};

/** Every page under root/docs/, repo-relative posix paths. */
function docsPages(root) {
  const docs = path.join(root, DOCS);
  if (!isDir(docs)) return [];
  return walk(docs).map(posix).filter((f) => f.endsWith(".mdx")).map((f) => `${DOCS}/${f}`).filter((f) => !f.startsWith(`${DOCS}/${ASSETS}/`)).sort();
}

/**
 * Profile findings for the named pages (repo-relative .mdx paths; omitted, every page under docs/):
 * [{ file, line, message, check, severity }], severity "fail" for a firm rule and "note" for a heuristic one.
 */
export function lintProfile(root, files) {
  root = path.resolve(root);
  const findings = [];
  for (const file of files ?? docsPages(root)) {
    const page = readProfilePage(file, readText(path.join(root, file)));
    for (const [check, fn] of Object.entries(PROFILE_CHECKS)) for (const f of fn(page)) findings.push({ file, line: f.line, message: f.message, check, severity: f.heuristic ? "note" : "fail" });
  }
  return findings.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

/** The pages a --profile run names: each path a page or a folder under docs/. Returns { files } or { error }. */
function profileTargets(root, paths) {
  if (!paths.length) return { files: docsPages(root) };
  const docs = path.join(root, DOCS), files = new Set();
  for (const p of paths) {
    const abs = path.resolve(p);
    if (abs !== docs && !inside(docs, abs)) return { error: `${p} is not under docs/; name a page or a folder under docs/` };
    if (isDir(abs)) for (const f of docsPages(root)) { if (abs === docs || inside(abs, path.join(root, f))) files.add(f); }
    else if (isFile(abs) && abs.endsWith(".mdx")) files.add(posix(path.relative(root, abs)));
    else return { error: `${p} is not an .mdx page or a folder under docs/` };
  }
  return { files: [...files].sort() };
}

// ---- the command ------------------------------------------------------------

function profileMain(root, paths) {
  const got = profileTargets(root, paths);
  if (got.error) { console.log(`docs-lint --profile: ${got.error}`); return 1; }
  const findings = lintProfile(root, got.files);
  for (const f of findings) console.log(`${f.severity === "note" ? "note: " : ""}${f.file}:${f.line}: ${f.message}`);
  const firm = findings.filter((f) => f.severity === "fail"), notes = findings.length - firm.length;
  const noted = notes ? `, ${notes} note(s)` : "";
  if (!firm.length) { console.log(`docs-lint --profile: ${got.files.length} page(s) meet the style profile${noted}`); return 0; }
  const by = {};
  for (const f of firm) by[f.check] = (by[f.check] ?? 0) + 1;
  console.log(`docs-lint --profile: ${firm.length} finding(s) in ${new Set(firm.map((f) => f.file)).size} of ${got.files.length} page(s): ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(", ")}${noted}`);
  return 1;
}

function main(argv) {
  const i = argv.indexOf("--root");
  const root = path.resolve(i === -1 ? path.join(import.meta.dirname, "..") : argv[i + 1] ?? ".");
  const p = argv.indexOf("--profile");
  if (p !== -1) return profileMain(root, argv.slice(p + 1).filter((a, k, all) => a !== "--root" && all[k - 1] !== "--root"));
  if (argv.includes("--figures")) {
    const found = lintFigureSources(root);
    for (const f of found) console.log(`${f.file}:${f.line}: ${f.message}`);
    console.log(found.length ? `docs-lint --figures: ${found.length} finding(s)` : "docs-lint --figures: the figure sources meet the contract");
    return found.length ? 1 : 0;
  }
  if (!isLive(root)) {
    console.log(`docs-lint: ${DOCS}/meta.json does not exist, so the docs tree is not on the contract yet; nothing checked`);
    return 0;
  }
  const findings = lintDocs(root);
  for (const f of findings) console.log(`${f.file}:${f.line}: ${f.message}`);
  console.log(findings.length ? `docs-lint: ${findings.length} finding(s)` : "docs-lint: the docs tree meets the contract");
  return findings.length ? 1 : 0;
}

const invoked = (() => { try { return fs.realpathSync(process.argv[1] ?? ""); } catch { return null; } })();
if (invoked === import.meta.filename) process.exitCode = main(process.argv.slice(2));
