// The writing area, read as an agent reads it: its routes, each with a
// name that matches its folder, a description that says when to take it and a
// route's frontmatter keys only, and no path, script or route named in a
// body that does not exist. Writing prose is the area's own page, not a route.
// The narrative route is held to the checker it runs and the reader it sends.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { namedDirs, pluginRootPaths, skillBody } from "../../lib.mjs";
import { COMMANDS, STRUCTURES, checkPlan, planStates, skeleton } from "../../../plugins/agentic-engineering/lib/narrative-plan.mjs";
import { AGENTCRAFT, area, frontmatter, routeBasics } from "./area-routes.mjs";

const AREA = area("writing");
const routes = AREA.routes;
const names = routes.map((r) => r.name);
// Started by the person: one rebuilds the profile, the other edits it.
const BY_HAND = ["calibrate", "review"];
// Everything an agent is sent to read: the area's page, its routes, and the rules the Stop hook hands a subagent.
const REFINE = path.join(AREA.dir, "hooks", "refine-profile.md");
const docs = [AREA.skill, ...routes, { name: "refine-profile", dir: path.dirname(REFINE), text: fs.readFileSync(REFINE, "utf8") }];

test("writing routes: the area ships exactly its four, and writing is the area's own page", () => {
  assert.deepEqual(names, ["audit", "calibrate", "narrative", "review"]);
  assert.deepEqual(names.filter((name) => AREA.starts(name) === "person"), BY_HAND, "the profile is changed by hand, prose is written by the model");
  assert.match(AREA.skill.fields.description, /\bUse every time\b/, "the area is what the model reaches for before it writes");
});

routeBasics(test, AREA, { when: /\bUse (when|every time)\b/i, cap: 700 });

for (const doc of [AREA.skill, ...routes]) {
  test(`writing routes: every file ${doc.name} links or names exists`, () => {
    for (const p of doc.text.split("\n").flatMap((line) => pluginRootPaths(line)).filter((p) => !p.placeholder)) {
      assert.ok(fs.existsSync(path.join(AGENTCRAFT, p.path.replace(/\.$/, ""))), `\${CLAUDE_PLUGIN_ROOT}/${p.path}`);
    }
    for (const m of doc.text.matchAll(/\]\((?!https?:)([^)#\s]+)\)/g)) assert.ok(fs.existsSync(path.resolve(doc.dir, m[1])), `link ${m[1]}`);
    for (const m of doc.text.matchAll(/(?<![\w/}])(scripts\/wlm\/[A-Za-z0-9_.-]+)/g)) assert.ok(fs.existsSync(path.join(AREA.dir, m[1])), m[1]);
  });
}

for (const route of routes) {
  test(`writing routes: a script ${route.name} runs is run with node, from the area's directory or the plugin's lib`, () => {
    for (const m of route.text.matchAll(/`([^`\n]*\.mjs[^`\n]*)`/g)) {
      if (!/^\s*\w+ /.test(m[1])) continue; // a bare path names a file; a command starts with a program
      assert.match(m[1], /^node "W\/scripts\/wlm\/[a-z-]+\.mjs"( <[a-z]+>)?$|^node "L\/narrative-plan\.mjs"( [a-z]+( \S.*)?)?$/, m[1]);
    }
  });
}

test("writing routes: no page, reference or rules file names Python or a shell script", () => {
  const files = fs.readdirSync(AREA.dir, { recursive: true }).map(String).filter((f) => f.endsWith(".md") && !f.startsWith(`history${path.sep}`));
  assert.ok(files.length >= 8);
  for (const file of files) {
    const text = fs.readFileSync(path.join(AREA.dir, file), "utf8");
    assert.doesNotMatch(text, /\bpython3?\b|[\w-]+\.py\b|[\w-]+\.sh\b/i, file);
  }
});

test("writing routes: every route a document points at is one the area ships", () => {
  for (const { name, text } of docs) {
    for (const m of text.matchAll(/(?<![\w/.-])\/agentic-engineering:writing ([a-z][a-z-]*)\b/g)) assert.ok(names.includes(m[1]), `${name}: ${m[0]}`);
    assert.doesNotMatch(text, /(?<![\w/.-])\/write-like-me:[a-z]/, `${name}: an address under the plugin's old name`);
  }
});

test("writing routes: the refinement rules name the budget script where it sits, relative to themselves", () => {
  const text = fs.readFileSync(REFINE, "utf8");
  const named = [...text.matchAll(/`(\.\.\/[A-Za-z0-9_./-]+\.mjs)`/g)].map((m) => m[1]);
  assert.deepEqual(named, ["../scripts/wlm/profile-budget.mjs"]);
  assert.ok(fs.existsSync(path.resolve(path.dirname(REFINE), named[0])));
});

test("writing routes: every reference and asset is linked from the document it sits under", () => {
  for (const doc of [AREA.skill, ...routes]) {
    for (const folder of ["references", "assets"]) {
      const dir = path.join(doc.dir, folder);
      for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        if (fs.statSync(path.join(dir, file)).isDirectory()) continue;
        assert.ok(doc.text.includes(`${folder}/${file}`), `${doc.name}/${folder}/${file} is not linked from its page`);
      }
    }
  }
});

// ---- the narrative route ---------------------------------------------------

const NARRATIVE = AREA.route("narrative");
const REFS = path.join(NARRATIVE.dir, "references");
const refs = fs.readdirSync(REFS).filter((f) => f.endsWith(".md")).sort().map((f) => ({ name: f, text: fs.readFileSync(path.join(REFS, f), "utf8") }));
const ref = (name) => refs.find((r) => r.name === name).text;
const READER = path.join(AGENTCRAFT, "agents", "fresh-reader.md");
// What the route sends an agent to read: itself, its references, and the reader it dispatches.
const told = [{ name: "ROUTE.md", text: NARRATIVE.text }, ...refs, { name: "agents/fresh-reader.md", text: fs.readFileSync(READER, "utf8") }];
const jsonFences = (text) => [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));

test("narrative: the route declares the plugin's lib as L, and nothing else of the plugin's, and the checker is there", () => {
  assert.deepEqual(namedDirs(NARRATIVE.text), [{ name: "L", rel: "../../../../lib" }]);
  assert.equal(path.resolve(NARRATIVE.dir, "../../../../lib"), path.join(AGENTCRAFT, "lib"));
  assert.ok(fs.existsSync(path.join(AGENTCRAFT, "lib", "narrative-plan.mjs")));
  assert.match(NARRATIVE.text, /`P` below is the plan's folder in the repo this run works in, `\.agents\/narrative\/<name>\/`/);
});

test("narrative: every checker command the route and its references run is one the checker has", () => {
  let run = 0;
  for (const { name, text } of [{ name: "ROUTE.md", text: NARRATIVE.text }, ...refs]) {
    for (const m of text.matchAll(/node "L\/narrative-plan\.mjs" ([a-z][a-z-]*)/g)) {
      run += 1;
      assert.ok(Object.hasOwn(COMMANDS, m[1]), `${name}: ${m[0]} is not one of ${Object.keys(COMMANDS).join(", ")}`);
    }
  }
  assert.ok(run >= 10, `${run} commands found`);
  const used = new Set([...NARRATIVE.text.matchAll(/node "L\/narrative-plan\.mjs" ([a-z][a-z-]*)/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), Object.keys(COMMANDS).sort(), "the route runs every command the checker has");
});

test("narrative: the route hands a mechanism to the figure route and interviews by the grill's method, and both are there", () => {
  for (const [areaName, route] of [["docs", "figure"], ["planning", "grill"]]) {
    assert.ok(NARRATIVE.text.includes(`/agentic-engineering:${areaName} ${route}`), `${areaName} ${route}`);
    assert.ok(fs.existsSync(path.join(AGENTCRAFT, "skills", areaName, "routes", route, "ROUTE.md")), `${areaName} ${route} is not a route`);
  }
});

test("narrative: the route hands a deck to the present route and a film to the video route, and both are there", () => {
  for (const [areaName, route] of [["docs", "present"], ["design", "video"]]) {
    assert.ok(NARRATIVE.text.includes(`/agentic-engineering:${areaName} ${route}`), `${areaName} ${route}`);
    assert.ok(fs.existsSync(path.join(AGENTCRAFT, "skills", areaName, "routes", route, "ROUTE.md")), `${areaName} ${route} is not a route`);
  }
});

test("narrative: sentences stay with the area, so the route restates no voice rule and names no profile file", () => {
  assert.doesNotMatch(NARRATIVE.text, /write-like-me\.md|WLM_PROFILE|Vary the rhythm/);
  assert.match(NARRATIVE.text, /this area's voice rules/);
});

test("narrative: the three stops are there in order, each sealed by accept after a yes, and every step says when it is done", () => {
  const at = ['accept "P" contract\n', "storyline:<id>", 'accept "P" plan\n'].map((gate) => NARRATIVE.text.indexOf(gate));
  assert.ok(at.every((i) => i !== -1), `a gate is missing: ${at}`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), "contract, then the storyline pick, then the beat plan");
  assert.ok(NARRATIVE.text.includes('accept "P" contract plan'), "the light path accepts both on one yes");
  const steps = NARRATIVE.text.match(/^## Step \d+: /gm) ?? [];
  assert.equal(steps.length, 8);
  assert.deepEqual(steps.map((s) => Number(/\d+/.exec(s)[0])), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok((NARRATIVE.text.match(/\*Done when:/g) ?? []).length >= steps.length, "a step with no done line");
  assert.ok((NARRATIVE.text.match(/\*\*wait for [^*]+\*\*/gi) ?? []).length >= 4, "a stop that does not say to wait");
  assert.match(NARRATIVE.text, /never run `accept`/, "what a run with no person does");
});

test("narrative: the route is within its length", () => {
  const words = NARRATIVE.body.split(/\s+/).filter(Boolean).length;
  assert.ok(words <= 1400, `${words} words`);
});

test("narrative: structures.md has one table row per structure the checker knows, and every function is written somewhere", () => {
  const text = ref("structures.md");
  for (const id of Object.keys(STRUCTURES)) {
    assert.equal(text.split("\n").filter((line) => line.startsWith(`| \`${id}\` |`)).length, 1, id);
  }
  const spans = new Set([...(text + ref("fiction.md")).matchAll(/`([^`\n]+)`/g)].map((m) => m[1]));
  for (const [id, { functions }] of Object.entries(STRUCTURES)) for (const fn of functions) assert.ok(spans.has(fn), `${id}: ${fn}`);
});

test("narrative: plan-format.md's worked example passes the check and is ready, and its light example has the skeleton's keys", () => {
  const [full, light] = jsonFences(ref("plan-format.md"));
  assert.deepEqual(checkPlan(full).errors, []);
  assert.equal(planStates(full).ready, true);
  const start = skeleton({ light: true });
  assert.deepEqual(Object.keys(light), Object.keys(start));
  assert.deepEqual(Object.keys(light.contract), Object.keys(start.contract));
  assert.deepEqual(checkPlan(light).errors, []);
});

test("narrative: the theory is credited once, in fiction.md, and nothing claims to conform to it", () => {
  const hits = told.flatMap(({ name, text }) => (text.match(/dramatica/gi) ?? []).map(() => name));
  assert.deepEqual(hits, ["fiction.md"]);
  for (const { name, text } of told) assert.doesNotMatch(text, /\b(compatible|certified|official|valid storyform)\b/i, name);
});

test("narrative: no em-dash and no emoji in the route, its references, or the reader", () => {
  for (const { name, text } of told) {
    assert.doesNotMatch(text, /\u2014/, `${name}: an em-dash`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${name}: an emoji`);
  }
});

test("narrative: the reader is an agent that can only read, and the route and the reader test name it", () => {
  const { fields } = frontmatter(fs.readFileSync(READER, "utf8"));
  assert.equal(fields.name, "fresh-reader");
  assert.equal(fields.tools, "Read");
  assert.ok(NARRATIVE.text.includes("agentic-engineering:fresh-reader"));
  assert.ok(ref("reader-test.md").includes("agentic-engineering:fresh-reader"));
  assert.ok(NARRATIVE.text.includes('--out "P/clean.md"'), "the reader is sent a clean copy, never the marked draft");
});

test("narrative: the area's own text says it covers structure and when to take the route first", () => {
  const body = skillBody(AREA.skill.text);
  const own = body.slice(0, body.indexOf("\n## Route\n"));
  assert.match(own, /`narrative` route/);
  assert.match(own, /\bstructure\b/);
  assert.match(own, /Three jobs come here/);
});
