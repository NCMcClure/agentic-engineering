// The modeling area's text, read as an agent reads it: the four routes and who
// starts them, and that every command, flag, profile, check, brief key, file
// and `mdl` helper a page names is one the code has. What is known comes from
// the code and its own --help, never from a list kept here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { walk } from "../../lib.mjs";
import { readBrief } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/brief.mjs";
import { ADAPTERS } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/adapters.mjs";
import { CHECKS } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/catalogue.mjs";
import { VERBS } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/contract.mjs";
import { profileNames } from "../../../plugins/agentic-engineering/skills/modeling/scripts/lib/core/profile.mjs";
import { area, code, routeBasics } from "./area-routes.mjs";
import { runNode } from "./helpers.mjs";

const AREA = area("modeling");
const MDL = path.join(AREA.dir, "scripts", "mdl.mjs");
const read = (rel) => fs.readFileSync(path.join(AREA.dir, rel), "utf8").replace(/\r\n/g, "\n");
const files = walk(AREA.dir).map((f) => f.split(path.sep).join("/"));
const pages = files.filter((f) => f.endsWith(".md")).map((f) => [f, read(f)]);
const all = pages.map(([, text]) => text).join("\n");
const tools = Object.keys(ADAPTERS);

const helps = new Map();
/** What one command's own --help prints, asked once. */
function help(...words) {
  const key = words.join(" ");
  if (!helps.has(key)) {
    const r = runNode(MDL, [...words, "--help"]);
    assert.equal(r.status, 0, `mdl.mjs ${key} --help: ${r.stderr}`);
    helps.set(key, r.stdout);
  }
  return helps.get(key);
}
const flagsIn = (text) => new Set(text.match(/--[a-z][a-z-]*/g) ?? []);
const commands = [...help().matchAll(/^ {2}([a-z]+) {2,}/gm)].map((m) => m[1]);

test("modeling routes: the area ships its four, the brief first, and none waits for a person", () => {
  assert.deepEqual(Object.keys(AREA.door.routes), ["brief", "solid", "hard-surface", "inspect"]);
  assert.equal(AREA.door.default, "brief", "the numbers come before the build");
  assert.deepEqual(AREA.routes.filter((r) => AREA.starts(r.name) === "person").map((r) => r.name), [], "the gate is the document rule, not who starts a route");
});

routeBasics(test, AREA, { heading: true });

test("modeling pages: the area's page is within its limits, and each route is short enough to follow", () => {
  assert.ok(AREA.skill.body.length <= 8000, `body ${AREA.skill.body.length}`);
  assert.ok(AREA.skill.fields.description.length <= 1536, `description ${AREA.skill.fields.description.length}`);
  for (const [name, r] of Object.entries(AREA.door.routes)) assert.ok(r.cue.length <= 60, `${name}: ${r.cue.length}`);
  for (const r of AREA.routes) assert.ok(r.text.split("\n").length <= 110, `${r.name}: ${r.text.split("\n").length} lines`);
  for (const [rel, text] of pages) assert.doesNotMatch(text, /[\u2014\p{Extended_Pictographic}]/u, rel);
});

test("modeling pages: every mdl command, its tool and its flags are ones the command takes", () => {
  let seen = 0;
  for (const [rel, text] of pages) {
    for (const line of code(text).join("\n").split("\n")) {
      const m = /\bnode "(?:W\/scripts\/mdl\.mjs|M)" ([a-z]+)(.*)$/.exec(line);
      if (!m) continue;
      const [, command, rest] = m, first = rest.trim().split(/\s+/)[0];
      assert.ok(commands.includes(command), `${rel}: mdl.mjs ${command}`);
      if (VERBS.includes(command) && first && !/^[<-]/.test(first)) assert.ok(tools.includes(first), `${rel}: ${command} ${first}`);
      const known = flagsIn(help(command, ...(tools.includes(first) ? [first] : [])) + (command === "check" || command === "profiles" ? "" : " --json"));
      for (const flag of flagsIn(rest)) if (flag !== "--help") assert.ok(known.has(flag), `${rel}: mdl.mjs ${command} ${tools.includes(first) ? first : ""} ${flag}`);
      seen++;
    }
  }
  assert.ok(seen >= 15, `the commands were found at all (${seen})`);
});

test("modeling pages: every flag named anywhere is some command's", () => {
  const known = new Set(commands.flatMap((c) => (VERBS.includes(c) ? tools.map((t) => help(c, t)) : [help(c)])).flatMap((t) => [...flagsIn(t)]));
  for (const [rel, text] of pages) for (const flag of flagsIn(code(text).join("\n"))) assert.ok(known.has(flag) || flag === "--help", `${rel}: ${flag}`);
});

test("modeling pages: every profile, check id and brief is one the checker reads", () => {
  const adapters = files.filter((f) => /^scripts\/lib\/[a-z]+\/adapter\.mjs$/.test(f)).map(read).join("\n");
  const groups = new Set(["solid", ...Object.keys(CHECKS).filter((id) => id.includes(".")).map((id) => id.split(".")[0])]);
  let ids = 0, briefs = 0;
  for (const [rel, text] of pages) {
    for (const m of text.matchAll(/--profile[ =]([a-z]+)/g)) assert.ok(profileNames().includes(m[1]), `${rel}: --profile ${m[1]}`);
    for (const m of text.matchAll(/(?<=[`"])([a-z]+)\.([a-z][a-z-]*)(?=[`"])/g)) {
      if (!groups.has(m[1])) continue;
      assert.ok(Object.hasOwn(CHECKS, m[0]) || adapters.includes(`"${m[0]}"`), `${rel}: ${m[0]}`);
      ids++;
    }
    for (const m of text.matchAll(/```json\n([\s\S]*?)```/g)) { readBrief(JSON.parse(m[1])); briefs++; }
    // A key quoted alone, `"clearances": [...]`, is held to the same reader.
    for (const m of text.matchAll(/`("[a-z]+": [^`]*)`/g)) readBrief(JSON.parse(`{"unit":"mm",${m[1]}}`));
  }
  assert.ok(ids >= 25 && briefs >= 1, `found at all (${ids} ids, ${briefs} briefs)`);
});

test("modeling pages: every bare check name in the reading tables is a check", () => {
  let seen = 0;
  for (const name of ["solid", "inspect"]) {
    const table = AREA.route(name).body.split("\n").filter((l) => /^\| `/.test(l));
    for (const row of table) for (const m of row.split("|")[1].matchAll(/`([a-z][a-z.-]*)`/g)) {
      if (profileNames().includes(m[1])) continue;
      assert.ok(Object.hasOwn(CHECKS, m[1]) || m[1].startsWith("solid."), `${name}: ${m[1]}`);
      seen++;
    }
  }
  assert.ok(seen >= 15, String(seen));
});

test("modeling pages: every file under W and every mdl helper named is there", () => {
  const python = read("scripts/dcc/model_blender.py");
  for (const [rel, text] of pages) {
    for (const m of text.matchAll(/\bW\/([A-Za-z0-9_./-]+\.[a-z]+)/g)) assert.ok(files.includes(m[1]), `${rel}: W/${m[1]}`);
    for (const m of code(text).join("\n").matchAll(/\bmdl\.([a-z]+)\b/g)) if (m[1] !== "mjs") assert.match(python, new RegExp(`def ${m[1]}\\(|self\\.${m[1]} =`), `${rel}: mdl.${m[1]}`);
  }
});

test("modeling pages: every reference and every profile is linked from a page, and every link lands", () => {
  const linked = new Set();
  for (const [rel, text] of pages) for (const m of text.matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) {
    const to = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
    assert.ok(files.includes(to), `${rel}: ${m[1]}`);
    if (to !== rel) linked.add(to);
  }
  for (const f of files.filter((x) => /^(references|assets)\//.test(x))) assert.ok(linked.has(f), `${f} is linked from no page`);
});

test("modeling pages: the two flags that reach the person's document are named only with the person's yes", () => {
  assert.match(AREA.skill.body, /`--allow-document` and `--accept-startup-cube` are passed only when the person has said yes in this session/);
  for (const [rel, text] of pages.filter(([f]) => f !== "SKILL.md")) assert.doesNotMatch(text, /--allow-document|--accept-startup-cube/, rel);
  for (const m of all.matchAll(/"(?:W\/scripts\/mdl\.mjs|M)" run plasticity[^`\n]*/g)) assert.match(m[0], /--preview-only/, m[0]);
});
