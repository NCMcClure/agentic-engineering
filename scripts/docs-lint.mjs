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
//
// Prints `file:line: message` per finding and sets exit code 1 on any. A tree
// without docs/meta.json is not on the contract yet: one line, exit 0.
import fs from "node:fs";
import path from "node:path";
import { AREA_PLUGIN, DOCS_SITE, isHistory, walk } from "./lib.mjs";

export const DOCS = "docs";
const ASSETS = "assets";
const REPO_URL = "https://github.com/NCMcClure/agentic-engineering/blob/main";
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
const META_KEYS = new Set(["title", "description", "pages"]);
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

function lintFrontmatter(fm, add) {
  if (!fm) { add(1, "the page has no frontmatter; open it with ---, a title: line, a description: line, and ---"); return; }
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
  for (const key of ["title", "description"]) {
    const got = seen.get(key);
    if (!got) add(1, `frontmatter has no ${key}; every page carries a non-empty title and description`);
    else if (!got.value.trim()) add(got.line, `frontmatter ${key} is empty; write one`);
  }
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
    const why = key === "root" ? "the site sets root itself" : key === "icon" ? "the site sets icons" : "it holds title, pages, and an optional description";
    add(lineOf(`"${key}"`), `meta.json takes no ${key} key; ${why}, so drop it`);
  }
  if (typeof meta.title !== "string" || !meta.title.trim()) add(lineOf('"title"'), 'meta.json needs a "title" string');
  if (meta.description !== undefined && typeof meta.description !== "string") add(lineOf('"description"'), 'meta.json "description" is a string');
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
  for (const page of pages) { ctx.file = page; lintPage(page, ctx, addAt(page)); }
  const README_ASSETS = readmeAssets(root); // the banner and the front page's figures: the root README's, not a page's
  for (const asset of assets) {
    const rel = relOf(asset);
    if (!ctx.referenced.has(rel) && !README_ASSETS.has(rel)) addAt(asset)(1, "no Figure shows this file (as its src, or the dark sibling of one); add a Figure for it or delete it");
  }
  lintSiteLinks(root, addAt);
  return findings.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

// ---- the command ------------------------------------------------------------

function main(argv) {
  const i = argv.indexOf("--root");
  const root = path.resolve(i === -1 ? path.join(import.meta.dirname, "..") : argv[i + 1] ?? ".");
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
