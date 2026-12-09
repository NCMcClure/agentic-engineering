// The design area's first-use documents, held to the code they describe: the
// journey and first-use routes, the reference that defends the numbers, and the
// contract's additions. Each route has a route's keys only and a description
// that says when; it names its directory from its own file, runs only the
// commands and subcommands pl.mjs has, quotes only paths the area ships, and
// hands off to what it names. The reference names every threshold, every kind
// of finding and the model's tag, read from the code, so a renamed key fails
// here. This suite reads the files directly, not the area's door.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { AGENTCRAFT, code, frontmatter, ROUTE_KEYS } from "./area-routes.mjs";
import { DEFAULT_THRESHOLDS, PIXEL_KINDS, READER_KINDS } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/first-use.mjs";
import { MODEL } from "../../../plugins/agentic-engineering/skills/design/scripts/lib/saliency.mjs";

const AREA = path.join(AGENTCRAFT, "skills", "design");
const SCRIPTS = path.join(AREA, "scripts");
const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const ROUTES = ["journey", "first-use"];
const routeFile = (name) => path.join(AREA, "routes", name, "ROUTE.md");
const REFERENCE = path.join(AREA, "references", "first-use.md");
const CONTRACT = path.join(AREA, "references", "contract.md");

// The commands pl.mjs registers, and the subcommands of the two this work adds.
const PL = read(path.join(SCRIPTS, "pl.mjs"));
const COMMANDS = new Set([...PL.slice(PL.indexOf("const COMMANDS = {"), PL.indexOf("\n};", PL.indexOf("const COMMANDS = {"))).matchAll(/^\s+"?([a-z-]+)"?: \[/gm)].map((m) => m[1]));
function subsOf(file) {
  const src = read(path.join(SCRIPTS, "commands", file));
  const start = src.indexOf("const SUBS = {");
  return new Set([...src.slice(start, src.indexOf("\n};", start)).matchAll(/^ {2}"?([a-z-]+)"?: \{/gm)].map((m) => m[1]));
}
const SUBS = { journey: subsOf("journey.mjs"), "first-use": subsOf("first-use.mjs") };

test("the code's own lists are what this suite reads", () => {
  for (const c of ["journey", "attention", "first-use", "groups", "review", "lint"]) assert.ok(COMMANDS.has(c), c);
  assert.deepEqual([...SUBS.journey].sort(), ["check", "model", "sheet"]);
  assert.deepEqual([...SUBS["first-use"]].sort(), ["score", "walk"]);
});

for (const name of ROUTES) {
  test(`design routes: ${name} exists, with exactly a route's three keys and a description that says when`, () => {
    assert.ok(fs.existsSync(routeFile(name)), `no ${path.relative(AGENTCRAFT, routeFile(name))}`);
    const { fields } = frontmatter(read(routeFile(name)));
    assert.deepEqual(Object.keys(fields).sort(), [...ROUTE_KEYS].sort());
    assert.equal(fields.name, name);
    assert.match(fields.description, /^(Use (when|for|before|to|after|at|on)|Run to) /, fields.description);
    assert.ok(fields.description.length <= 400, `${fields.description.length} characters`);
    assert.ok(fields["argument-hint"].trim(), "an argument hint");
  });

  test(`design routes: ${name} names W from its own file and never writes the host's variables`, () => {
    const text = read(routeFile(name));
    assert.match(text, /`W` below is `\.\.\/\.\.` from the directory this file is in/);
    assert.doesNotMatch(text, /\$\{CLAUDE_PLUGIN_ROOT\}/);
    assert.doesNotMatch(text, /\$\{CLAUDE_PLUGIN_DATA\}/);
    assert.match(text, /`P` below is `node "W\/scripts\/pl\.mjs"`/);
  });

  test(`design routes: ${name} runs only commands pl.mjs registers, and only subcommands journey and first-use handle`, () => {
    const { body } = frontmatter(read(routeFile(name)));
    const calls = [];
    for (const snippet of code(body)) {
      for (const line of snippet.split("\n")) {
        for (const m of line.matchAll(/(?:^|[\s(])(?:P|node "W\/scripts\/pl\.mjs") ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?/g)) calls.push([m[1], m[2] ?? null, line.trim()]);
      }
    }
    assert.ok(calls.length >= 3, `it runs the CLI (${calls.length} calls)`);
    for (const [command, sub, line] of calls) {
      assert.ok(COMMANDS.has(command), `'${command}' is not a pl.mjs command: ${line}`);
      if (SUBS[command]) assert.ok(sub && SUBS[command].has(sub), `'${command} ${sub}' is not a subcommand: ${line}`);
    }
  });

  test(`design routes: every W path ${name} quotes is in the area`, () => {
    const text = read(routeFile(name));
    const paths = [...text.matchAll(/(?<=["`])W\/((?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+)/g)].map((m) => m[1].replace(/\.+$/, ""));
    assert.ok(paths.length > 0, "it names a file of the area");
    for (const p of paths) assert.ok(fs.existsSync(path.join(AREA, p)), `W/${p}`);
  });
}

test("design routes: journey interviews by grill, hands its model to the docs figure route, and leads to first-use", () => {
  const text = read(routeFile("journey"));
  for (const address of ["/agentic-engineering:planning grill", "/agentic-engineering:docs figure", "/agentic-engineering:docs stills", "/agentic-engineering:design first-use"]) {
    assert.ok(text.includes(address), address);
  }
  assert.match(text, /one question at a time/i);
  assert.match(text, /\.agents\/perceptual\/journeys\/<name>\.json/);
  assert.match(text, /do not invent a journey/i, "with no person to answer, the journey is owed");
  assert.match(text, /shot-harness/);
});

test("design routes: first-use dispatches the blind reader, owes the walk without subagents, and fails nothing", () => {
  const text = read(routeFile("first-use"));
  const { fields } = frontmatter(text);
  assert.ok(text.includes("agentic-engineering:first-timer"));
  assert.match(text, /no subagents[\s\S]{0,300}owed/i);
  assert.match(fields.description, /nothing fails automatically/i);
  assert.match(text, /purposeMatch/);
  assert.match(text, /never the key/i);
  assert.ok(text.includes("/agentic-engineering:design judge"));
  assert.ok(text.includes("W/references/first-use.md"));
});

test("design reference: first-use.md names every threshold, every kind of finding, and the model's tag", () => {
  const text = read(REFERENCE);
  for (const key of Object.keys(DEFAULT_THRESHOLDS)) assert.ok(text.includes(`\`${key}\``), `threshold ${key}`);
  for (const [key, value] of Object.entries(DEFAULT_THRESHOLDS)) assert.ok(text.includes(String(value)), `${key}'s value ${value}`);
  for (const kind of [...PIXEL_KINDS, ...READER_KINDS, "detour"]) assert.ok(text.includes(`\`${kind}\``), `kind ${kind}`);
  assert.ok(text.includes(MODEL), `model ${MODEL}`);
  assert.match(text, /firstUse\.thresholds/);
  for (const source of ["Itti", "Walther", "Mack", "Rosenholtz", "WCAG 2.2"]) assert.ok(text.includes(source), source);
});

test("design contract: it names the journey files and the first-use report", () => {
  const text = read(CONTRACT);
  for (const s of ["journeys/<name>.json", "first-use.<name>.json", "attention.<source>.json", "runs/first-use/<name>.walk.json", "runs/journeys/<name>.sheet.png", "journey.<name>.png"]) {
    assert.ok(text.includes(s), s);
  }
  for (const word of ["journey", "step", "target", "look", "reader"]) assert.match(text, new RegExp(`^- \\*\\*${word}\\*\\*:`, "m"), `the word ${word}`);
});

test("design first-use documents: no em-dash and no emoji", () => {
  for (const file of [...ROUTES.map(routeFile), REFERENCE, CONTRACT]) {
    const text = read(file);
    assert.ok(!text.includes("—"), `${path.basename(path.dirname(file))}/${path.basename(file)} has an em-dash`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${path.basename(file)} has an emoji`);
  }
});
