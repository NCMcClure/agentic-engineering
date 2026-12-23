#!/usr/bin/env node
// Checks the shape of every task folder here against README.md.
//   node validate-tasks.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const problems = [];

const num = (v) => typeof v === "number" && Number.isFinite(v);
const text = (v) => typeof v === "string" && v.trim() !== "";
const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(num);
const vecs = (v) => Array.isArray(v) && v.every(vec);
const box = (v) => Array.isArray(v) && v.length === 2 && v.every(vec) && v[0].every((lo, i) => lo < v[1][i]);
const loose = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => n === null || num(n));
const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(num);
const range = (v) => num(v?.min) && num(v?.max) && v.min <= v.max;
const axis = (v) => ["x", "y", "z"].includes(v);
const side = (v) => ["solid", "empty", "any"].includes(v);
const pose = (p) => (p?.rotate ? vec(p.rotate.point) && vec(p.rotate.axis) && num(p.rotate.degrees) : vec(p?.translate));
const is = (want) => (v) => v === want;
const opt = (test) => Object.assign((v) => v === undefined || test(v), { optional: true });

/** Filled per task: does this name parts the task declares? */
let known = new Set();
const part = (v) => v === "all" || (Array.isArray(v) ? v.length > 0 && v.every((p) => known.has(p)) : known.has(v));

// type: [params, expect, tol]. A tol of null is written as null.
const TYPES = {
  parts: [{}, (e) => (Number.isInteger(e?.count) && e.count > 0) || (Array.isArray(e?.names) && e.names.every((n) => known.has(n))), null],
  bounds: [{ parts: part, each: opt(is(true)) }, (e) => loose(e?.min) && loose(e?.max) && [...e.min, ...e.max].some(num), num],
  volume: [{ part }, num, num],
  closed: [{ parts: part }, is("closed"), null],
  outward: [{ parts: part }, is("outward"), null],
  clean: [{ parts: part }, is("clean"), null],
  shells: [{ parts: part }, Number.isInteger, null],
  triangles: [{ parts: part }, range, null],
  probe: [{ part, solid: vecs, empty: vecs }, is("as listed"), num],
  cylinder: [{ part, axis, center: vec, radius: num, from: num, to: num, inside: side, outside: side, arc: opt(pair) }, is("as listed"), num],
  gap: [{ a: part, b: part, move_b: opt(vec) }, range, num],
  move: [{ part, against: part, poses: (v) => Array.isArray(v) && v.length > 0 && v.every(pose) }, (e) => e === "clear" || e === "blocked", num],
  seam: [{ part, axis, a: num, b: num, region: (v) => Array.isArray(v) && v.length === 2 && v.every(pair), step: num }, num, num],
  sharp_edges: [{ parts: part, angle: num }, num, num],
  transform: [{ part }, (e) => vec(e?.origin), num],
  matches: [{ part, ignore: opt((v) => Array.isArray(v) && v.every(box)) }, is(0), num],
};

function checkTask(dir) {
  const at = (...p) => path.join(HERE, dir, ...p);
  const bad = (why) => problems.push(`${dir}: ${why}`);
  const json = (file) => {
    try { return JSON.parse(fs.readFileSync(at(file), "utf8")); } catch (e) { bad(`${file} does not read (${e.message})`); return null; }
  };
  const prompt = fs.existsSync(at("prompt.md")) ? fs.readFileSync(at("prompt.md"), "utf8") : "";
  const task = json("task.json");
  const hidden = json("hidden.json");
  if (!text(prompt)) bad("prompt.md is missing or empty");
  if (!task || !hidden) return 0;

  const step = task.tool === "plasticity";
  if (!step && task.tool !== "blender") bad(`task.json: tool is ${JSON.stringify(task.tool)}`);
  if (task.id !== dir || hidden.id !== dir) bad("id is not the folder's name in both files");
  if (task.deliverable !== (step ? "out.step" : "out.glb")) bad("deliverable does not fit the tool");
  if (!prompt.includes(`\`${task.deliverable}\``)) bad("prompt.md does not name the deliverable");
  if (task.unit !== (step ? "mm" : "m") || hidden.unit !== task.unit) bad("unit does not fit the tool, or differs between the files");
  if (!text(task.title)) bad("task.json: no title");
  if (!num(task.hint?.minutes) || !num(task.hint?.turns)) bad("task.json: hint needs minutes and turns");
  if (!Array.isArray(task.tags) || !task.tags.length || !task.tags.every(text)) bad("task.json: tags must be a list of words");
  if (!Array.isArray(task.supplied)) bad("task.json: supplied must be a list");
  for (const file of task.supplied ?? []) {
    if (!text(file.path) || !prompt.includes(`\`${file.path}\``)) bad(`supplied file ${file.path} is not named in prompt.md`);
    if (!text(file.generator) || !fs.existsSync(at(file.generator))) bad(`supplied file ${file.path} has no generator script`);
  }

  if (!num(hidden.weld) || !num(hidden.spacing)) bad("hidden.json: weld and spacing must be numbers");
  if (step) {
    if (!hidden.bodies || !Object.values(hidden.bodies).every(box)) bad("hidden.json: bodies must give each part a box");
    known = new Set(Object.keys(hidden.bodies ?? {}));
  } else {
    if (!Array.isArray(hidden.names) || !hidden.names.every(text)) bad("hidden.json: names must list the parts");
    known = new Set(hidden.names ?? []);
    for (const name of known) if (!prompt.includes(`\`${name}\``)) bad(`prompt.md does not name the part ${name}`);
  }
  const checks = Array.isArray(hidden.checks) ? hidden.checks : [];
  if (checks.length < 10 || checks.length > 16) bad(`${checks.length} checks; a task has 10 to 16`);
  if (new Set(checks.map((c) => c.id)).size !== checks.length) bad("two checks share an id");
  if (checks.some((c) => c.type === "matches")) {
    const ref = hidden.reference;
    if (!(ref?.file && task.supplied.some((f) => f.path === ref.file)) && !(ref?.generator && fs.existsSync(at(ref.generator)))) bad("a matches check needs a reference");
  }

  for (const c of checks) {
    const wrong = (why) => bad(`check ${c.id}: ${why}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id ?? "")) wrong("id must be lower-case words joined by hyphens");
    if (!text(c.description) || !text(c.tol_reason)) wrong("description and tol_reason must be written");
    if (c.weight !== 1) wrong("weight must be 1");
    const spec = TYPES[c.type];
    if (!spec) { wrong(`unknown type ${c.type}`); continue; }
    const [params, expect, tol] = spec;
    for (const [key, test] of Object.entries(params)) if (!test(c.params?.[key])) wrong(`params.${key} is ${c.params?.[key] === undefined ? "missing" : "not valid"}`);
    for (const key of Object.keys(c.params ?? {})) if (!(key in params)) wrong(`params.${key} is not a parameter of ${c.type}`);
    if (!expect(c.expect)) wrong("expect is not valid for its type");
    if (tol === null ? c.tol !== null : !(num(c.tol) && c.tol >= 0)) wrong(tol === null ? "tol must be null" : "tol must be a number");
    if (c.type === "probe" && !(c.params?.solid?.length || c.params?.empty?.length)) wrong("a probe needs points");
  }
  for (const file of fs.readdirSync(at())) if (/\.(md|json|m?js)$/.test(file) && /\u2014/.test(fs.readFileSync(at(file), "utf8"))) bad(`${file} has an em-dash`);
  return checks.length;
}

const dirs = fs.readdirSync(HERE, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
let total = 0;
for (const dir of dirs) total += checkTask(dir);
for (const p of problems) console.error(`FAIL ${p}`);
if (problems.length) process.exitCode = 1;
else console.log(`ok: ${dirs.length} tasks, ${total} checks`);
