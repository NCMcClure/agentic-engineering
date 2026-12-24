// The three copies of the plugin the sessions load, built from the working tree:
//
//   A  the plugin with every trace of the modeling area taken out
//   B  the area's tools, under a bare page (bare-page.md): what the command
//      line is, and none of the area's routes, references or craft
//   C  the plugin as it is
//
// What may differ is small and known, and everything else is byte-equal:
//   A  loses skills/modeling/, its entry in start-here, its hooks, and each
//      place a list, a table row or a changelog line names it
//   B  keeps skills/modeling/scripts/ and assets/profiles/, takes bare-page.md
//      as the area's SKILL.md, and a bare entry in start-here, since the real
//      one hands off to routes B does not have
// A trace this does not know how to take out is an error that names the line,
// never an arm that quietly knows about the area.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ENTRY_DATA, ENTRY_FILE, GUIDED_FILE, renderEntry, renderGuided } from "../../../gen-guide.mjs";
import { AREA_PLUGIN } from "../../../lib.mjs";

export const AREA = "modeling";
export const ARMS = ["A", "B", "C"];
const PLUGIN = `plugins/${AREA_PLUGIN}`, HOME = `skills/${AREA}/`;
const KEPT_IN_B = [`${HOME}scripts/`, `${HOME}assets/profiles/`];
const BARE_PAGE = path.join(import.meta.dirname, "bare-page.md");
const BARE_ENTRY = { cue: "run a script in a 3D tool, and check the file it made", how: "One command line for Blender and Plasticity.", uses: [{ want: "make, change, check or export a 3D model", to: AREA }] };
const TRACE = /modell?ing\b|\bmdl\b|plasticity/i;
/** The one other use of the word: a paper the design area cites by its title. */
const NOT_THE_AREA = /Walther and Koch \(2006\), "Modeling/;
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const isText = (bytes) => !bytes.includes(0);
const posix = (p) => p.split(path.sep).join("/");

/** Every line that still names the area, as `file:line: text`. */
export function traces(files) {
  const found = [];
  for (const [rel, bytes] of files) {
    if (TRACE.test(rel)) found.push(`${rel}: the file's name`);
    if (isText(bytes)) bytes.toString("utf8").split("\n").forEach((line, i) => { if (TRACE.test(line) && !NOT_THE_AREA.test(line)) found.push(`${rel}:${i + 1}: ${line.trim().slice(0, 160)}`); });
  }
  return found;
}

/** The plugin's files under `dir`, as a map from path to bytes. */
export function readPlugin(dir) {
  return new Map(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name))
    .map((file) => [posix(path.relative(dir, file)), fs.readFileSync(file)]).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** One hash for a whole copy: the same files with the same bytes give the same one. */
export const hashOf = (files) => sha([...files].map(([rel, bytes]) => `${rel}\0${sha(bytes)}\n`).sort().join(""));

/** Take the area's word out of a list in running text, or a quoted list in code. */
function unlist(line) {
  const word = `["'\`]?${AREA}["'\`]?(?:: \\d+)?`;
  return line.replace(new RegExp(`(?<=[\\w"'\`)], )${word}, `, "g"), "").replace(new RegExp(`(?<=[([{] ?)${word}, `, "g"), "").replace(new RegExp(`,? and ${word}(?![\\w-])`, "g"), "").replace(new RegExp(`, ${word}(?= ?[)\\]}])`, "g"), "");
}

function scrub(rel, text, count) {
  if (rel === "hooks/hooks.json") {
    const doc = JSON.parse(text);
    if (!TRACE.test(text)) return text;
    for (const [event, groups] of Object.entries(doc.hooks)) {
      doc.hooks[event] = groups.map((g) => ({ ...g, hooks: g.hooks.filter((h) => !TRACE.test(JSON.stringify(h))) })).filter((g) => g.hooks.length);
      if (!doc.hooks[event].length) delete doc.hooks[event];
    }
    return `${JSON.stringify(doc, null, 2)}\n`;
  }
  const document = /(^|\/)(README|CHANGELOG)\.md$/.test(rel), lines = [];
  for (const line of text.split("\n")) {
    if (!TRACE.test(line) || NOT_THE_AREA.test(line)) { lines.push(line); continue; }
    const without = unlist(line);
    if (!TRACE.test(without)) lines.push(without);
    // A person's page, a table's row, a comment or a keyword of its own can go whole. Anything else stays, and is reported.
    else if (!document && !/^\s*(\||\/\/|"[\w -]+",?\s*$)/.test(line)) lines.push(line);
  }
  // "nine areas" with eight left would tell the session that one is missing.
  return lines.join("\n").replace(new RegExp(`\\b${NUMBERS[count + 1]}(?= areas\\b)`, "gi"), (n) => (n[0] === n[0].toUpperCase() ? NUMBERS[count][0].toUpperCase() + NUMBERS[count].slice(1) : NUMBERS[count]));
}

/** Copy the plugin's files as git would commit them, so a build's leftovers in the checkout reach no arm. */
function copyTree(root, to) {
  const files = execFileSync("git", ["-C", root, "ls-files", "-z", "-co", "--exclude-standard", "--", PLUGIN], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter((f) => f && fs.existsSync(path.join(root, f)));
  for (const rel of files) {
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.copyFileSync(path.join(root, rel), path.join(to, rel));
  }
}

const dropArea = (dir) => fs.rmSync(path.join(dir, PLUGIN, HOME), { recursive: true, force: true });
function editEntry(dir, change) {
  const file = path.join(dir, ENTRY_DATA), doc = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!doc.areas?.[AREA]) return false;
  change(doc);
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, ENTRY_FILE), renderEntry(dir));
  fs.writeFileSync(path.join(dir, GUIDED_FILE), renderGuided(dir));
  return true;
}

function makeA(dir) {
  dropArea(dir);
  editEntry(dir, (doc) => {
    delete doc.areas[AREA];
    // The group's title says models too, which no trace of the area's name would show.
    doc.groups = doc.groups.map((g) => (g.areas.includes(AREA) ? { ...g, title: g.title.replace(", the look, and the models ", " and the look "), areas: g.areas.filter((a) => a !== AREA) } : g)).filter((g) => g.areas.length);
    if (doc.groups.some((g) => /\bmodels?\b/i.test(g.title))) throw new Error("arm A's start-here still has a group whose title names models");
  });
  const plugin = path.join(dir, PLUGIN), count = fs.readdirSync(path.join(plugin, "skills"), { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(plugin, "skills", e.name, "routes"))).length;
  for (const [rel, bytes] of readPlugin(plugin)) {
    if (!isText(bytes) || /(^|\/)history\//.test(rel)) continue;
    const text = bytes.toString("utf8"), now = scrub(rel, text, count);
    if (now !== text) fs.writeFileSync(path.join(plugin, rel), now);
  }
}

function makeB(dir) {
  const plugin = path.join(dir, PLUGIN);
  for (const rel of readPlugin(path.join(plugin, HOME)).keys()) if (!KEPT_IN_B.some((keep) => `${HOME}${rel}`.startsWith(keep))) fs.rmSync(path.join(plugin, HOME, rel));
  fs.copyFileSync(BARE_PAGE, path.join(plugin, HOME, "SKILL.md"));
  editEntry(dir, (doc) => { doc.areas[AREA] = BARE_ENTRY; });
}

/** Which files differ between two copies, with how: "only in", "missing" or "changed", from the second's side. */
export function differences(from, to) {
  const out = {};
  for (const rel of new Set([...from.keys(), ...to.keys()])) {
    if (!to.has(rel)) out[rel] = "missing";
    else if (!from.has(rel)) out[rel] = "only here";
    else if (!from.get(rel).equals(to.get(rel))) out[rel] = "changed";
  }
  return out;
}

/** What each arm may differ in from the plugin as it is; anything outside it is a bug in this file. */
const MAY = {
  A: (rel, how) => rel.startsWith(HOME) || how === "changed",
  B: (rel) => rel.startsWith(HOME) || [ENTRY_DATA, ENTRY_FILE, GUIDED_FILE].includes(`${PLUGIN}/${rel}`),
};

/**
 * Build the arms under `out`, a folder for each. Returns, for each arm, `dir` (what --plugin-dir takes), its `hash`, and
 * `differs`, every file that is not byte-equal to arm C's. Throws when A still names the area.
 */
export function buildArms({ root, out }) {
  if (!fs.existsSync(path.join(root, PLUGIN, HOME, "scripts", "mdl.mjs"))) throw new Error(`there is no ${AREA} area in ${root}: nothing to compare`);
  const arms = {}, files = {};
  for (const arm of ARMS) {
    const dir = path.join(out, arm);
    fs.rmSync(dir, { recursive: true, force: true });
    copyTree(root, dir);
    if (arm === "A") makeA(dir);
    if (arm === "B") makeB(dir);
    files[arm] = readPlugin(path.join(dir, PLUGIN));
    arms[arm] = { dir: path.join(dir, PLUGIN), hash: hashOf(files[arm]) };
  }
  for (const arm of ARMS) {
    arms[arm].differs = differences(files.C, files[arm]);
    const stray = arm === "C" ? [] : Object.entries(arms[arm].differs).filter(([rel, how]) => !MAY[arm](rel, how));
    if (stray.length) throw new Error(`arm ${arm} differs where it may not: ${stray.map(([rel, how]) => `${rel} (${how})`).join(", ")}`);
  }
  const left = traces(files.A);
  if (left.length) throw new Error(`arm A still names the ${AREA} area, and arms.mjs does not know how to take these out:\n  ${left.join("\n  ")}`);
  return arms;
}
