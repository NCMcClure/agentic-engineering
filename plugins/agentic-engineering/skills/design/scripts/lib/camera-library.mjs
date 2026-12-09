// The camera recipe library: where recipes and shooting styles live, and how a
// project pins the ones its shots use.
//
// Three places hold them, in order of authority for a project:
//
//   the pins      <root>/.agents/camera/recipes/<id>.json and styles/<id>.json,
//                 committed, with <root>/.agents/camera/pin.json recording each
//                 pinned id's kind, origin, content hash, and where it came from.
//   the library   <data>/camera/recipes/<id>.json and styles/<id>.json: the
//                 person's own, on the machine, never committed.
//   the catalog   assets/camera/catalog.json, shipped with the plugin, read-only.
//
// A shot resolves only from the pin (resolvePinned), so neither a plugin update
// nor a library edit can move it; status says when a pin's source has moved on
// (behind), when the repo's copy was edited (local), or when it is gone (missing).
// No function here reads the clock or draws a random number.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { validateRecipe } from "./camera.mjs";

export const CATALOG_FILE = path.join(import.meta.dirname, "..", "..", "assets", "camera", "catalog.json");
/** The repo's pin folder and record, relative to its root. */
export const PIN_DIR = path.join(".agents", "camera");
export const PIN_FILE = path.join(PIN_DIR, "pin.json");
/** The library folder, relative to the area's data directory. */
export const LIBRARY_DIR = "camera";
export const KINDS = Object.freeze(["recipe", "style"]);
export const STATES = Object.freeze(["current", "behind", "local", "missing"]);

const FOLDER = { recipe: "recipes", style: "styles" };
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const fmt = (v) => JSON.stringify(v);

// ---- plumbing --------------------------------------------------------------------------------

/** JSON with keys sorted at every depth: what a content hash is taken over, so reformatting a file is not an edit. */
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** The sha256 (hex) of a recipe's or style's content, independent of key order and whitespace. */
export const contentHash = (v) => crypto.createHash("sha256").update(canonical(v)).digest("hex");

/** Write JSON atomically: two-space indent, a trailing newline, a temp file renamed into place. */
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
  return file;
}

/** A JSON file's value; undefined when there is no file; throws with the file named when it does not parse. */
function readJson(file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return undefined; throw e; }
  try { return JSON.parse(text); } catch (e) { throw new Error(`${file} does not parse: ${e.message}`); }
}

function checkId(id) {
  if (typeof id !== "string" || !ID.test(id)) throw new Error(`an id is lowercase words joined by hyphens, got ${fmt(id)}`);
  return id;
}

const pinPath = (root, kind, id) => path.join(root, PIN_DIR, FOLDER[kind], `${id}.json`);
const libPath = (data, kind, id) => path.join(data, LIBRARY_DIR, FOLDER[kind], `${id}.json`);
const withoutLearned = (v) => { const { learned, ...rest } = v; return rest; };

// ---- the catalog -----------------------------------------------------------------------------

/** The shipped catalog: { version, easings, recipes }. `file` is for tests. */
export function loadCatalog(file = CATALOG_FILE) {
  const c = readJson(file);
  if (!isObj(c) || !Array.isArray(c.recipes)) throw new Error(`${file} is not a camera catalog (it needs a recipes list)`);
  return c;
}

// ---- validation ------------------------------------------------------------------------------

/**
 * The problems with a recipe as the library keeps it: validateRecipe's, after setting aside a `learned` block
 * (written by the study, kept as an opaque object).
 */
export function recipeProblems(recipe) {
  if (!isObj(recipe)) return ["a recipe must be a JSON object"];
  const problems = [];
  if (Object.hasOwn(recipe, "learned") && !isObj(recipe.learned)) problems.push("learned must be an object");
  return [...problems, ...validateRecipe(withoutLearned(recipe))];
}

const STYLE_FIELDS = ["schema", "kind", "id", "title", "recipes", "habits", "learned"];
const HABIT_FIELDS = ["shotSeconds", "cutsPerMinute", "transitionShare", "moveShare", "handheld", "composition"];

/**
 * The problems with a style, each one sentence; empty when it is sound. `known(id)` says whether a recipe id
 * resolves in the same lookup the style will be read from.
 */
export function styleProblems(style, { known = () => true } = {}) {
  if (!isObj(style)) return ["a style must be a JSON object"];
  const problems = [];
  for (const k of Object.keys(style)) if (!STYLE_FIELDS.includes(k)) problems.push(`the style has an unknown field '${k}' (allowed: ${STYLE_FIELDS.join(", ")})`);
  if (style.schema !== 1) problems.push(`schema must be 1, got ${fmt(style.schema)}`);
  if (style.kind !== "style") problems.push(`kind must be "style", got ${fmt(style.kind)}`);
  if (typeof style.id !== "string" || !ID.test(style.id)) problems.push(`id must be lowercase words joined by hyphens, got ${fmt(style.id)}`);
  const id = typeof style.id === "string" ? style.id : "style";
  if (typeof style.title !== "string" || style.title.trim() === "") problems.push(`${id}: title must be a non-empty string`);
  if (!Array.isArray(style.recipes) || style.recipes.length === 0) problems.push(`${id}: recipes must be a list of at least one recipe id`);
  else {
    const seen = new Set();
    for (const r of style.recipes) {
      if (typeof r !== "string" || !ID.test(r)) { problems.push(`${id}: recipe ${fmt(r)} is not an id`); continue; }
      if (seen.has(r)) problems.push(`${id}: recipe '${r}' is listed twice`);
      seen.add(r);
      if (!known(r)) problems.push(`${id}: recipe '${r}' is in neither the library nor the catalog`);
    }
  }
  if (Object.hasOwn(style, "learned") && !isObj(style.learned)) problems.push(`${id}: learned must be an object`);
  const h = style.habits;
  if (!isObj(h)) { problems.push(`${id}: habits must be an object of ${HABIT_FIELDS.join(", ")}`); return problems; }
  for (const k of Object.keys(h)) if (!HABIT_FIELDS.includes(k)) problems.push(`${id} habits has an unknown field '${k}' (allowed: ${HABIT_FIELDS.join(", ")})`);
  const may = (k, ok, what) => { if (Object.hasOwn(h, k) && !ok(h[k])) problems.push(`${id} habits: ${k} must be ${what}, got ${fmt(h[k])}`); };
  const share = (v) => isNum(v) && v >= 0 && v <= 1;
  may("shotSeconds", (v) => isNum(v) && v > 0, "a positive number of seconds");
  may("cutsPerMinute", (v) => isNum(v) && v >= 0, "a number, 0 or more");
  may("transitionShare", share, "a share from 0 to 1");
  may("moveShare", share, "a share from 0 to 1");
  may("handheld", share, "a share from 0 to 1 of the shots that are handheld");
  if (Object.hasOwn(h, "composition")) {
    if (!Array.isArray(h.composition)) problems.push(`${id} habits: composition must be a list of { text, basis }`);
    else h.composition.forEach((c, i) => {
      const at = `${id} habits composition ${i}`;
      if (!isObj(c)) { problems.push(`${at} must be { text, basis }`); return; }
      for (const k of Object.keys(c)) if (!["text", "basis"].includes(k)) problems.push(`${at} has an unknown field '${k}'`);
      if (typeof c.text !== "string" || c.text.trim() === "") problems.push(`${at}: text must be a sentence`);
      if (c.basis !== "observed" && c.basis !== "measured") problems.push(`${at}: basis must be "observed" or "measured", got ${fmt(c.basis)}`);
    });
  }
  return problems;
}

// ---- reading the three places ----------------------------------------------------------------

/** Every entry in a folder of <id>.json files, as { id, content }; a file that does not parse throws. */
function readFolder(dir) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((n) => n.endsWith(".json") && ID.test(n.slice(0, -5))).sort().map((n) => ({ id: n.slice(0, -5), content: readJson(path.join(dir, n)) }));
}

/** The library's entries: [{ id, kind, content }]. Empty without a data directory. */
function libraryEntries(data) {
  if (!data) return [];
  return KINDS.flatMap((kind) => readFolder(path.join(data, LIBRARY_DIR, FOLDER[kind])).map((e) => ({ ...e, kind })));
}

/** pin.json: { schema: 1, pins: { <id>: { kind, origin, sha256, from } } }; an empty record when there is none. */
export function readPins(root) {
  const p = readJson(path.join(root, PIN_FILE));
  if (p === undefined) return { schema: 1, pins: {} };
  if (!isObj(p) || p.schema !== 1 || !isObj(p.pins)) throw new Error(`${PIN_FILE} is not a schema 1 pin record ({ "schema": 1, "pins": { ... } })`);
  return p;
}

/**
 * Where an id would be pinned from: the library, then the catalog. Returns
 * { id, kind, origin, content, from } or null. `from` is { library: <hash> } or { catalog: <version> }.
 */
function source(id, { data, catalog }) {
  for (const kind of KINDS) {
    if (!data) break;
    const content = readJson(libPath(data, kind, id));
    if (content !== undefined) return { id, kind, origin: "library", content, from: { library: contentHash(content) } };
  }
  const r = catalog.recipes.find((x) => x.id === id);
  return r ? { id, kind: "recipe", origin: "catalog", content: r, from: { catalog: catalog.version } } : null;
}

/** One pin's state: missing (file gone), local (edited in the repo), behind (its source moved on), else current. */
function pinState(id, entry, { root, data, catalog }) {
  const content = readJson(pinPath(root, entry.kind, id));
  const src = source(id, { data, catalog });
  const sourceNow = src && src.origin === entry.origin && src.kind === entry.kind ? contentHash(src.content) : null;
  const state = content === undefined ? "missing"
    : contentHash(content) !== entry.sha256 ? "local"
    : sourceNow !== null && sourceNow !== entry.sha256 ? "behind"
    : "current";
  return { state, content, source: sourceNow === null ? "gone" : "present", sourceContent: sourceNow === null ? null : src.content };
}

const titleOf = (c) => (isObj(c) && typeof c.title === "string" ? c.title : null);

/**
 * Every recipe and style in the three places: [{ id, kind, origin, title, state? }], origin `catalog`, `library`
 * or `pin`; a pin also carries `state` (current, behind, local, missing). An id may appear once per place.
 */
export function list({ data = null, root = null, catalog = loadCatalog() } = {}) {
  const out = catalog.recipes.map((r) => ({ id: r.id, kind: "recipe", origin: "catalog", title: titleOf(r) }));
  for (const e of libraryEntries(data)) out.push({ id: e.id, kind: e.kind, origin: "library", title: titleOf(e.content) });
  if (root) {
    for (const [id, entry] of Object.entries(readPins(root).pins)) {
      const s = pinState(id, entry, { root, data, catalog });
      out.push({ id, kind: entry.kind, origin: "pin", title: titleOf(s.content), state: s.state, from: entry.origin });
    }
  }
  return out;
}

/**
 * One recipe or style, from the most authoritative place that has it: the pin (when its file is there), the
 * library, then the catalog. Returns { id, kind, origin, content, state? }; throws naming the id when none has it.
 */
export function show(id, { data = null, root = null, catalog = loadCatalog() } = {}) {
  checkId(id);
  if (root) {
    const entry = readPins(root).pins[id];
    if (entry) {
      const s = pinState(id, entry, { root, data, catalog });
      if (s.content !== undefined) return { id, kind: entry.kind, origin: "pin", content: s.content, state: s.state };
    }
  }
  const src = source(id, { data, catalog });
  if (!src) throw new Error(`no recipe or style '${id}' in ${root ? "this repo's pins, " : ""}the library or the catalog`);
  return { id, kind: src.kind, origin: src.origin, content: src.content };
}

// ---- writing ---------------------------------------------------------------------------------

/**
 * Save a recipe or style into the library. `input` is a file path or the object itself; `as` saves it under
 * another id. Refuses an id the catalog ships, an unsound entry (naming each problem), and an id the library
 * already holds unless `replace`. Returns { id, kind, file, replaced }.
 */
export function save(input, { data, as = null, replace = false, catalog = loadCatalog() } = {}) {
  if (!data) throw new Error("the library lives in the area's data directory, and none was given (--data)");
  let value = input;
  if (typeof input === "string") {
    value = readJson(path.resolve(input));
    if (value === undefined) throw new Error(`no such file: ${input}`);
  }
  if (!isObj(value)) throw new Error("a recipe or style must be a JSON object");
  value = structuredClone(value);
  if (as !== null) value.id = checkId(as);
  if (!KINDS.includes(value.kind)) throw new Error(`kind must be "recipe" or "style", got ${fmt(value.kind)}`);
  const problems = value.kind === "recipe" ? recipeProblems(value)
    : styleProblems(value, { known: (r) => source(r, { data, catalog })?.kind === "recipe" });
  if (problems.length) throw new Error(`the ${value.kind} is unsound: ${problems.join("; ")}`);
  const { id, kind } = value;
  if (catalog.recipes.some((r) => r.id === id)) throw new Error(`'${id}' is a recipe the catalog ships; save yours under another id (--as <id>)`);
  const other = KINDS.find((k) => k !== kind && fs.existsSync(libPath(data, k, id)));
  if (other) throw new Error(`the library already holds a ${other} named '${id}'; ids are shared by recipes and styles`);
  const file = libPath(data, kind, id);
  const replaced = fs.existsSync(file);
  if (replaced && !replace) throw new Error(`the library already holds the ${kind} '${id}'; --replace overwrites it`);
  writeJson(file, value);
  return { id, kind, file, replaced };
}

/**
 * Pin recipes and styles into the repo: copy each (and, for a style, the recipes it names) into
 * <root>/.agents/camera/ and record its hash in pin.json. An existing pin is never overwritten without `upgrade`,
 * and a pin edited in the repo (local) not even then, unless `force`. A file the record does not know is only
 * replaced with `force`. Returns { ok, results: [{ id, kind, action, reason? }] }, action one of wrote, moved,
 * kept, refused; ok is false when any was refused. Nothing is written when an id is unknown or unsound.
 */
export function pin(ids, { data = null, root, upgrade = false, force = false, catalog = loadCatalog() } = {}) {
  if (!root) throw new Error("pinning needs the repo's root (--root)");
  if (!Array.isArray(ids) || ids.length === 0) throw new Error("name at least one recipe or style to pin");
  const record = readPins(root);
  const queue = [];
  const named = new Set();
  for (const id of ids) {
    checkId(id);
    const src = source(id, { data, catalog });
    if (!src) throw new Error(`no recipe or style '${id}' in the library or the catalog`);
    queue.push({ src, named: true });
    named.add(id);
  }
  for (const { src } of [...queue]) {
    if (src.kind !== "style") continue;
    const bad = styleProblems(src.content, { known: (r) => source(r, { data, catalog })?.kind === "recipe" });
    if (bad.length) throw new Error(`the style '${src.id}' is unsound: ${bad.join("; ")}`);
    for (const r of src.content.recipes) if (!named.has(r)) { named.add(r); queue.push({ src: source(r, { data, catalog }), named: false }); }
  }
  for (const { src } of queue) {
    if (src.kind !== "recipe") continue;
    const bad = recipeProblems(src.content);
    if (bad.length) throw new Error(`the recipe '${src.id}' is unsound: ${bad.join("; ")}`);
  }

  const results = [];
  for (const { src, named: asked } of queue) {
    const { id, kind } = src;
    const entry = record.pins[id];
    const hash = contentHash(src.content);
    const file = pinPath(root, kind, id);
    const take = (action) => {
      writeJson(file, src.content);
      if (entry && entry.kind !== kind) { try { fs.rmSync(pinPath(root, entry.kind, id)); } catch { /* not there */ } }
      record.pins[id] = { kind, origin: src.origin, sha256: hash, from: src.from };
      results.push({ id, kind, action });
    };
    const refuse = (reason) => results.push({ id, kind, action: "refused", reason });
    const keep = (reason) => results.push({ id, kind, action: "kept", reason });
    if (!entry) {
      if (fs.existsSync(file) && !force) refuse(`${path.relative(root, file).split(path.sep).join("/")} is there but pin.json does not record it; --force replaces it`);
      else take("wrote");
      continue;
    }
    const s = pinState(id, entry, { root, data, catalog });
    const same = entry.origin === src.origin && entry.kind === kind && entry.sha256 === hash;
    if (s.state === "local") {
      if (force) take("moved");
      else refuse(`the repo's copy was edited since it was pinned (local); --force discards the edit`);
    } else if (s.state === "missing") {
      if (same || upgrade || force) take(same ? "wrote" : "moved");
      else refuse(`the pinned file is gone and its source has moved on; --upgrade pins the new one`);
    } else if (same) {
      keep("already current");
    } else if (upgrade || force) {
      take("moved");
    } else if (asked) {
      refuse(`already pinned (${s.state}); --upgrade moves it`);
    } else {
      keep(`already pinned (${s.state}); --upgrade moves it`);
    }
  }
  if (results.some((r) => r.action === "wrote" || r.action === "moved")) writeJson(path.join(root, PIN_FILE), record);
  return { ok: !results.some((r) => r.action === "refused"), results };
}

/**
 * The repo's pins: { ok, pins: [{ id, kind, origin, state, source }], problems }. `source` is `present` or `gone`
 * (the library or catalog no longer holds it, which leaves the pin usable). ok when every pin is current, and
 * every pinned style's recipes are pinned too.
 */
export function status({ data = null, root, catalog = loadCatalog() } = {}) {
  if (!root) throw new Error("status needs the repo's root (--root)");
  let record;
  try { record = readPins(root); } catch (e) { return { ok: false, pins: [], problems: [e.message] }; }
  const pins = [], problems = [];
  for (const [id, entry] of Object.entries(record.pins).sort(([a], [b]) => a.localeCompare(b))) {
    const s = pinState(id, entry, { root, data, catalog });
    pins.push({ id, kind: entry.kind, origin: entry.origin, state: s.state, source: s.source });
    if (entry.kind === "style" && isObj(s.content) && Array.isArray(s.content.recipes)) {
      for (const r of s.content.recipes) if (record.pins[r]?.kind !== "recipe") problems.push(`the style '${id}' names '${r}', which is not pinned`);
    }
  }
  return { ok: problems.length === 0 && pins.every((p) => p.state === "current"), pins, problems };
}

/** The sentence a shot fails with when its recipe or style is not pinned. */
export const notPinned = (id) =>
  `'${id}' is not pinned in this repo, so a shot cannot use it: pin it with \`pl.mjs camera pin ${id}\`, which copies it into .agents/camera/ so a plugin update or a library edit cannot move the shot.`;

/**
 * What a shot uses: the repo's pinned copy of an id, and nothing else. Returns { id, kind, origin, sha256,
 * recorded (the hash pin.json holds), local (the two differ: the pin was edited by hand), content, recipe? }; for a recipe, `recipe` is the content without its `learned` block, ready for resolveRecipe.
 * Throws the pin-it sentence when the id is not pinned, and says so when its file is gone or unsound.
 */
export function resolvePinned(id, { root } = {}) {
  if (!root) throw new Error("resolving a pinned recipe needs the repo's root (--root)");
  checkId(id);
  const entry = readPins(root).pins[id];
  if (!entry) throw new Error(notPinned(id));
  const content = readJson(pinPath(root, entry.kind, id));
  if (content === undefined) throw new Error(`pin.json records '${id}' but ${path.join(PIN_DIR, FOLDER[entry.kind], `${id}.json`)} is gone: pin it again with \`pl.mjs camera pin ${id}\``);
  const problems = entry.kind === "recipe" ? recipeProblems(content) : styleProblems(content, { known: (r) => readPins(root).pins[r]?.kind === "recipe" });
  if (problems.length) throw new Error(`the pinned ${entry.kind} '${id}' is unsound: ${problems.join("; ")}`);
  // `local`: the file is not the one that was pinned. It is still what a shot uses, since the repo's copy is the authority.
  const sha256 = contentHash(content);
  const out = { id, kind: entry.kind, origin: entry.origin, sha256, recorded: entry.sha256, local: sha256 !== entry.sha256, content };
  if (entry.kind === "recipe") out.recipe = withoutLearned(content);
  return out;
}
