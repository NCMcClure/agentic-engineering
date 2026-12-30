// The one plugin's skills, as a host lists them: the entry skill a person
// types, and the nine areas a model calls. A tenth area, or a skill
// that is neither, changes what every session's listing costs and what a
// person can type, so the set is pinned here and each area's suite pins its
// own routes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { AREA_PLUGIN, ENTRY_SKILL, parseFrontmatter } from "../../lib.mjs";
import { AGENTCRAFT, area } from "./area-routes.mjs";
import { REPO } from "./helpers.mjs";

const AREAS = [
  "agents", "code", "delivery", "design", "docs", "harness", "modeling", "planning", "writing",
];
const SKILLS = path.join(AGENTCRAFT, "skills");
const dirs = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();

test("protoform: its only skills are protoform and the nine areas", () => {
  assert.equal(path.basename(AGENTCRAFT), AREA_PLUGIN);
  assert.deepEqual(dirs(SKILLS), [...AREAS, ENTRY_SKILL].sort());
  for (const name of AREAS) assert.ok(fs.existsSync(path.join(SKILLS, name, "routes")), `${name} holds routes/, which is what makes a skill an area`);
  assert.equal(fs.existsSync(path.join(SKILLS, ENTRY_SKILL, "routes")), false, "the entry skill is not an area");
});

test("protoform: a person can type the entry skill and nothing else", () => {
  const entry = parseFrontmatter(fs.readFileSync(path.join(SKILLS, ENTRY_SKILL, "SKILL.md"), "utf8"));
  assert.equal(entry.name, ENTRY_SKILL);
  assert.notEqual(entry["user-invocable"], "false");
  assert.notEqual(entry["disable-model-invocation"], "true", "a model may send a person's question here too");
  for (const name of AREAS) assert.equal(area(name).skill.fields["user-invocable"], "false", `${name} is in the slash menu`);
});

test("protoform: the entry skill asks about every area once, and names each to an agent", () => {
  const entry = JSON.parse(fs.readFileSync(path.join(SKILLS, ENTRY_SKILL, "protoform.json"), "utf8"));
  assert.deepEqual(entry.groups.flatMap((g) => g.areas).sort(), AREAS, "each area is in exactly one group");
  assert.deepEqual(Object.keys(entry.areas).sort(), AREAS);
  for (const [name, said] of Object.entries(entry.areas)) {
    const a = area(name);
    // A use hands off to a route, or to the area's own page where the job is the area's and no route's.
    for (const use of said.uses ?? []) if (use.to && use.to !== name) assert.ok(a.route(use.to), `${name}: "${use.want}" hands off to ${use.to}, which is not a route`);
  }
  const description = parseFrontmatter(fs.readFileSync(path.join(SKILLS, ENTRY_SKILL, "SKILL.md"), "utf8")).description;
  for (const name of AREAS) assert.ok(description.includes(name), `the entry skill's description does not name ${name}`);
});

// An agent routes any prompt from the entry skill's own page, so every route is on it. What only the menu needs is a file away.
test("protoform: the entry skill's directory holds every route once, with who starts it, and the menu is a file apart", () => {
  const text = fs.readFileSync(path.join(SKILLS, ENTRY_SKILL, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
  const directory = text.slice(text.indexOf("\n## The areas\n"));
  for (const name of AREAS) {
    const { door } = area(name);
    const section = directory.split(`\n### ${name}\n`)[1]?.split("\n### ")[0];
    assert.ok(section?.includes(door.lead), `${name}: its lead is not in the directory`);
    const listed = [...section.matchAll(/^- `([^`]+)`( \(person\))?: (.+)$/gm)].map((m) => [m[1], Boolean(m[2]), m[3]]);
    assert.deepEqual(listed, Object.entries(door.routes).map(([route, r]) => [route, r.starts === "person", r.cue]), name);
  }
  assert.ok(text.includes("`guided.md`"), "the skill sends a person with no task to the menu");
  assert.doesNotMatch(text, /They want to/, "the menu's tables are read only when it is used");
  assert.match(fs.readFileSync(path.join(SKILLS, ENTRY_SKILL, "guided.md"), "utf8"), /^\| They want to \| Hand off to \| Starts it \|$/m);
});

test("protoform: it is the only directory under plugins/, and the only plugin the catalog lists", () => {
  assert.deepEqual(dirs(path.join(REPO, "plugins")), [AREA_PLUGIN]);
  const catalog = JSON.parse(fs.readFileSync(path.join(REPO, ".claude-plugin", "marketplace.json"), "utf8"));
  assert.deepEqual(catalog.plugins.map((p) => p.name), [AREA_PLUGIN]);
});

// The root README's figure of the plugin draws one page per route, to the
// real counts, and says how many there are. Its numbers are in its model, so
// a route added or removed fails here until the figure is retaken:
//   pt still routes-behind-names --gif --dark --out docs/assets
test("the routes-behind-names figure draws each area's routes to the count its door holds", () => {
  const model = JSON.parse(fs.readFileSync(path.join(REPO, ".agents", "picture-this", "figures", "routes-behind-names", "model.json"), "utf8"));
  const doors = Object.fromEntries(AREAS.map((name) => [name, Object.keys(area(name).door.routes).length]));
  assert.deepEqual(Object.fromEntries(model.data.areas.map((a) => [a.id, a.routes])), doors, "edit the figure's model.json to the doors, then retake its GIFs");
  const total = Object.values(doors).reduce((n, c) => n + c, 0);
  for (const text of [model.title, model.claim, model.beats[0].plain]) assert.ok(text.includes(`${total} routes`), `"${text}" should say ${total} routes`);
  const readme = fs.readFileSync(path.join(REPO, "README.md"), "utf8");
  assert.ok(readme.includes(`keeps ${total} routes behind ten names`), "the README's alt text for the figure");
  assert.equal(AREAS.length + 1, 10, "ten names: the entry skill and the areas");
});

// The Hooks page's figure of a session draws one square per command, to the
// real counts, so a hook added or removed fails here until it is retaken:
//   pt still hooks-along-a-session --gif --fps 10 --out docs/assets/figures
test("the hooks-along-a-session figure draws every event of hooks.json, with one square per command", () => {
  const model = JSON.parse(fs.readFileSync(path.join(REPO, ".agents", "picture-this", "figures", "hooks-along-a-session", "model.json"), "utf8"));
  const map = JSON.parse(fs.readFileSync(path.join(AGENTCRAFT, "hooks", "hooks.json"), "utf8")).hooks;
  const counts = Object.fromEntries(Object.entries(map).map(([event, groups]) => [event, groups.reduce((n, g) => n + g.hooks.length, 0)]));
  assert.deepEqual(Object.fromEntries(model.data.events.map((e) => [e.event, e.scripts])), counts, "edit the figure's model.json to hooks.json, then retake its GIF");
  const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  const said = [`${total} commands`, `${words[Object.keys(counts).length]} events`];
  for (const text of said) assert.ok(model.title.includes(text), `"${model.title}" should say ${text}`);
  // Each caption says its own events' counts.
  for (const beat of model.beats.filter((b) => !b.rest)) for (const id of beat.focus) {
    const { event } = model.data.events.find((e) => e.of === id);
    assert.match(beat.plain.toLowerCase(), new RegExp(`\\b${words[counts[event]]}\\b`), `${beat.id}: ${event} runs ${words[counts[event]]}`);
  }
});
