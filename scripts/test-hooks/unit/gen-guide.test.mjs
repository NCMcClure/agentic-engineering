// gen-guide.mjs writes three kinds of file from data: each area's SKILL.md
// (its frontmatter and `## Route` block, from door.json and each route's own
// frontmatter), the entry skill's table, and the reference pages under
// docs/reference/, which are held to the docs contract. An area is a
// skill directory that holds `routes/`; the committed tree's own files are the
// generator's output. The fixture is a marketplace of the same shape: the
// one plugin, holding an area named `demo`.
// An address under the plugin is built here, never written out, so the gate
// does not read this file's own lines as addresses of this checkout.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { lintDocs, lintProfile, tagsProblem } from "../../docs-lint.mjs";
import { ENTRY_PLUGIN, REFERENCE, ROUTE_END, ROUTE_TABLE_HEAD, areaData, areaFile, areas, docsTargets, generate, generated, mdxText, readArea, readEntry, routeFile, routeNames, routesTitle, runsOn } from "../../gen-guide.mjs";
import { parseFrontmatter } from "../../lib.mjs";
import { REPO, runNode, tempDir, write } from "./helpers.mjs";

const ONE = ENTRY_PLUGIN;
const AREA = areaFile(ONE, "demo");
const AREA_DATA = areaData(ONE, "demo");
const ALPHA = routeFile(ONE, "demo", "alpha");
/** The area's address, as an agent calls it. */
const ADDRESS = [`/${ONE}`, "demo"].join(":");
/** A string as a pattern that matches it and nothing else. */
const exact = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const ROUTES = {
  lead: "Does demo work in two steps.",
  default: "alpha",
  routes: {
    alpha: { cue: "start the alpha thing" },
    beta: { cue: "set beta up", starts: "person" },
  },
};

const skill = (name, description, extra = "") =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n${extra}---\n\n# ${name}\n\nWhat ${name} does.\n`;

// A marketplace of the one shape: the plugin, which holds an area.
function fixture(t, door = ROUTES) {
  const dir = tempDir(t, "gen-guide-");
  write(dir, ".claude-plugin/marketplace.json", JSON.stringify({ name: "fixture-market", owner: { name: "test" }, plugins: [
    { name: ONE, source: `./plugins/${ONE}`, description: "Every area in one plugin.", category: "testing" },
  ] }));
  write(dir, `plugins/${ONE}/.claude-plugin/plugin.json`, JSON.stringify({ name: ONE, version: "0.1.0", description: "The one plugin." }));
  write(dir, ALPHA, skill("alpha", "Starts the alpha thing from a card. Use when a card is ready to start. Reads the board first.", 'argument-hint: "<card id> [--now|--later]"\n'));
  write(dir, routeFile(ONE, "demo", "beta"), skill("beta", "Sets beta up in a project. Use when CLAUDE.md is missing or the .agents/ tree is stale."));
  if (door) write(dir, AREA_DATA, `${JSON.stringify(door, null, 2)}\n`);
  write(dir, `plugins/${ONE}/CHANGELOG.md`, CHANGES);
  write(dir, `plugins/${ONE}/hooks/hooks.json`, JSON.stringify(HOOKS));
  // The page the reference index sends you to for installing, which is written by hand.
  write(dir, "docs/guide/getting-started/installing.mdx", "---\ntitle: Installing\ndescription: Put the plugin on your machine.\n---\n\nInstall it.\n");
  write(dir, "docs/guide/getting-started/meta.json", JSON.stringify({ title: "Getting started", pages: ["installing"] }));
  return dir;
}
// What Protoform asks about the fixture's one area, and the skill it belongs to.
const START = {
  groups: [{ title: "Work it through", header: "Work", areas: ["demo"] }],
  areas: { demo: { cue: "do demo work in two steps", how: "Alpha starts the work; beta sets it up first, once.", uses: [
    { want: "start any demo work", to: "demo" }, { want: "start the alpha thing", to: "alpha" }, { want: "set beta up", to: "beta", starts: "person" },
  ] } },
};
const withStart = (dir) => {
  write(dir, `plugins/${ONE}/skills/protoform/protoform.json`, JSON.stringify(START));
  write(dir, `plugins/${ONE}/skills/protoform/SKILL.md`, skill("protoform", "Use when a person asks what is here.", 'argument-hint: "[the task]"\n'));
  return dir;
};
const CHANGES = "# Changelog\n\n- **0.1.0**: Routes take `<card id>`; a {brace} and a <tag> are text.\n- **0.0.1**: The first one.\n";
const guard = (file) => `command -v node >/dev/null 2>&1 || exit 0; node "\${CLAUDE_PLUGIN_ROOT}/${file}"`;
const HOOKS = {
  hooks: {
    SessionStart: [{ matcher: "startup|resume", hooks: [{ type: "command", command: guard("hooks/session-start.mjs"), timeout: 10 }] }],
    Stop: [{ hooks: [{ type: "command", command: guard("skills/demo/hooks/stop.mjs"), timeout: 5 }] }],
  },
  modules: ["../skills/demo/hooks/register.mjs"],
};
const page = (dir, name) => read(dir, `${REFERENCE}/${name}`);
const gen = (dir, ...flags) => runNode("scripts/gen-guide.mjs", ["--root", dir, ...flags]);
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), "utf8");
const written = (t, door) => { const dir = fixture(t, door); const result = gen(dir, "--write"); return { dir, result, text: read(dir, AREA) }; };
const routeSection = (text) => text.slice(text.indexOf("\n## Route\n"));
const count = (text, part) => text.split(part).length - 1;
const recue = (dir) => write(dir, AREA_DATA, JSON.stringify({ ...ROUTES, default: "beta" }));

// ---- the committed tree ----------------------------------------------------

test("every file the generator writes in this checkout is its output", () => {
  const results = generate(REPO);
  assert.ok(results.some((r) => r.rel === `${REFERENCE}/index.mdx`));
  assert.deepEqual(results.filter((r) => r.state !== "current").map(generated), []);
});

test("every area and every route is in its committed routes page, and no plugin but the one", () => {
  const found = areas(REPO);
  assert.equal(found.length, 9);
  const index = read(REPO, `${REFERENCE}/index.mdx`);
  for (const { plugin, area } of found) {
    const text = read(REPO, `${REFERENCE}/routes/${area}.mdx`);
    const title = routesTitle(area);
    assert.match(text, new RegExp(`^title: "${title}"$`, "m"));
    assert.match(index, new RegExp(`\\| \\[${title}\\]\\(\\./routes/${area}\\.mdx\\) \\| ${routeNames(REPO, plugin, area).length} \\|$`, "m"), area);
    for (const route of routeNames(REPO, plugin, area)) assert.match(text, new RegExp(`^\\| \`${exact(route)}\` \\| `, "m"), `${area} ${route}`);
    // The address is said once, in the opening, and never under the area's old plugin name.
    assert.ok(text.includes(`\`/${plugin}:${area} <route>\``), area);
    assert.equal(text.includes(`\`/${area}:`), false, `an address under ${area}`);
  }
  assert.ok(index.includes("[Installing](../guide/getting-started/installing.mdx)"));
  assert.deepEqual(JSON.parse(read(REPO, `${REFERENCE}/routes/meta.json`)).pages, readEntry(REPO).groups.flatMap((g) => g.areas));
});

// A later change that breaks a page fails here, not only in the slow gate.
test("this checkout's docs tree meets the docs contract", () => {
  assert.ok(fs.existsSync(path.join(REPO, "docs/meta.json")), "the tree is live");
  assert.deepEqual(lintDocs(REPO).map((f) => `${f.file}:${f.line}: ${f.message}`), []);
});

test("every page of this checkout's reference meets the style profile, the changelog by its own exemptions", () => {
  const pages = docsTargets(REPO).map((p) => p.rel).filter((rel) => rel.endsWith(".mdx"));
  assert.ok(pages.length >= 12);
  assert.deepEqual(lintProfile(REPO, pages).map((f) => `${f.file}:${f.line}: ${f.message}`), []);
});

test("the committed changelog page carries every version of CHANGELOG.md, newest first, and hooks.mdx every command of hooks.json", () => {
  const versions = [...read(REPO, `plugins/${ONE}/CHANGELOG.md`).matchAll(/^- \*\*([^*]+)\*\*/gm)].map((m) => m[1]);
  assert.ok(versions.length > 10);
  const changelog = read(REPO, `${REFERENCE}/changelog.mdx`);
  assert.deepEqual([...changelog.matchAll(/^### (.+)$/gm)].map((m) => m[1]), versions);
  assert.deepEqual([...changelog.matchAll(/^## (.+)$/gm)].map((m) => m[1]), [...new Set(versions.map((v) => `Version ${v.split(".")[0]}`))]);
  const hooks = read(REPO, `${REFERENCE}/hooks.mdx`);
  const map = JSON.parse(read(REPO, `plugins/${ONE}/hooks/hooks.json`));
  for (const [event, groups] of Object.entries(map.hooks)) for (const g of groups) for (const h of g.hooks) {
    const script = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)"/.exec(h.command)[1];
    assert.ok(hooks.includes(`| ${event} | ${runsOn(g.matcher)} | \`${script}\` |`), `${event} ${script}`);
  }
});

// ---- areas -----------------------------------------------------------------

test("an area is a skill directory of the one plugin that holds routes/, and a route a directory there with a ROUTE.md", (t) => {
  const dir = fixture(t);
  write(dir, `plugins/${ONE}/skills/demo/routes/empty/notes.md`, "No ROUTE.md, so no route.\n");
  // A skill with no routes/ is no area, and neither is anything in another directory.
  write(dir, `plugins/${ONE}/skills/protoform/SKILL.md`, skill("protoform", "Use when a person asks what is here."));
  write(dir, "plugins/demo/skills/alpha/routes/alpha/ROUTE.md", skill("alpha", "A route with no plugin to be in."));
  assert.deepEqual(areas(dir), [{ plugin: ONE, area: "demo" }]);
  assert.deepEqual(routeNames(dir, ONE, "demo"), ["alpha", "beta"]);
});

test("--write gives an area a skill whose description is the lead, then each route as an argument with its cue, callable by a model and out of the slash menu", (t) => {
  const { result, text } = written(t);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, new RegExp(`^wrote ${exact(AREA)}$`, "m"));
  const fm = parseFrontmatter(text);
  assert.equal(fm.name, "demo");
  assert.equal(fm.description, "Does demo work in two steps. Routes are its arguments, not skills: alpha (start the alpha thing); beta (set beta up).");
  assert.equal(fm["user-invocable"], "false");
  assert.equal(fm["disable-model-invocation"], undefined, "an area stays callable: a hidden one is refused");
  assert.equal(fm["argument-hint"], "[route] [the route's arguments]");
  assert.deepEqual(Object.keys(fm), ["name", "description", "user-invocable", "argument-hint"]);
});

test("an area's table has a row per route: its cue, its use-when sentence, its arguments, who starts it", (t) => {
  const { text } = written(t);
  assert.ok(text.includes(`\n${ROUTE_TABLE_HEAD}\n`));
  assert.match(text, /^\| `alpha` \| start the alpha thing \| Use when a card is ready to start\. \| `<card id> \[--now\\\|--later\]` \| agent \|$/m);
  assert.match(text, /^\| `beta` \| set beta up \| Use when CLAUDE\.md is missing or the \.agents\/ tree is stale\. \|  \| person \|$/m);
  assert.equal(count(text, ROUTE_END), 1);
  assert.ok(text.endsWith(`${ROUTE_END}\n`), text.slice(-120));
});

test("an area says where a route is from its own directory, that a route is read and never called, and names no plugin-root variable", (t) => {
  const section = routeSection(written(t).text);
  assert.match(section, /`routes\/<route>\/ROUTE\.md`/);
  assert.match(section, /directory this file is in/);
  assert.match(section, /Their first word is the route: read that route's `ROUTE\.md` and follow it, with the rest as its arguments\./);
  assert.match(section, /when none plainly does, the default, `alpha`/);
  assert.match(section, /never a skill to call/);
  assert.match(section, /After a compaction, read your route's `ROUTE\.md` again/);
  assert.doesNotMatch(section, /CLAUDE_PLUGIN_ROOT/);
  assert.doesNotMatch(section, /SKILL\.md/);
});

test("an area with a person-started route says what that means, and one without does not", (t) => {
  assert.match(routeSection(written(t).text), /A `person` route runs when the person asks for it/);
  const agents = { ...ROUTES, routes: { alpha: ROUTES.routes.alpha, beta: { cue: "set beta up" } } };
  assert.doesNotMatch(routeSection(written(t, agents).text), /`person` route/);
});

test("a missing area, and one a route's description or a cue has left behind, exits 1 until --write repairs it", (t) => {
  const dir = fixture(t);
  const missing = gen(dir);
  assert.equal(missing.status, 1, "no area yet");
  assert.match(missing.stdout, new RegExp(`^${exact(AREA)} is missing: node scripts/gen-guide\\.mjs --write$`, "m"));
  gen(dir, "--write");
  assert.equal(gen(dir).status, 0);
  write(dir, ALPHA, skill("alpha", "Starts alpha. Use when the board says alpha is next."));
  const stale = gen(dir);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, new RegExp(`^${exact(AREA)} is stale: node scripts/gen-guide\\.mjs --write$`, "m"));
  gen(dir, "--write");
  assert.equal(gen(dir).status, 0);
  assert.match(read(dir, AREA), /^\| `alpha` \| start the alpha thing \| Use when the board says alpha is next\. \|/m);
  write(dir, AREA_DATA, JSON.stringify({ ...ROUTES, routes: { ...ROUTES.routes, beta: { cue: "first-time beta setup", starts: "person" } } }));
  assert.equal(gen(dir).status, 1, "a cue changed");
  gen(dir, "--write");
  assert.match(parseFrontmatter(read(dir, AREA)).description, /beta \(first-time beta setup\)\.$/);
});

test("the generator takes the areas, then the entry skill, then the reference pages, and says of each what it did", (t) => {
  const dir = fixture(t);
  const pages = ["index.mdx", "routes/demo.mdx", "changelog.mdx", "hooks.mdx", "routes/meta.json", "meta.json"].map((p) => `${REFERENCE}/${p}`);
  assert.deepEqual(generate(dir).map((r) => [r.rel, r.state]), [[AREA, "missing"], ...pages.map((p) => [p, "missing"])]);
  assert.equal(generate(dir)[0].label, `area ${ONE}/demo`);
  assert.equal(fs.existsSync(path.join(dir, AREA)), false, "without write nothing is written");
  assert.deepEqual(generate(dir, { write: true }).map((r) => r.state), Array(7).fill("wrote"));
  assert.deepEqual(generate(dir, { write: true }).map((r) => r.state), Array(7).fill("current"));
  assert.equal(generated({ rel: AREA, state: "current" }), `${AREA} is current`);
});

// ---- what a person wrote is kept --------------------------------------------

test("hand-written text on either side of the Route section survives a regeneration", (t) => {
  const { dir, text } = written(t);
  const intro = "Demo work fails one way: nobody starts it. This area starts it.\n";
  const doctrine = "\n## Doctrine\n\nEvery route reads the board before it writes to it.\n";
  fs.writeFileSync(path.join(dir, AREA), text.replace("\n## Route\n", `\n${intro}\n## Route\n`) + doctrine);
  recue(dir);
  assert.equal(gen(dir).status, 1, "the default route changed");
  gen(dir, "--write");
  const after = read(dir, AREA);
  assert.ok(after.includes(intro) && after.endsWith(doctrine), after);
  assert.match(after, /the default, `beta`/);
  assert.equal(gen(dir).status, 0);
});

test("a `## Route` line inside a code fence or an HTML comment is not the section, and the text after it is kept", (t) => {
  for (const own of ["```md\n## Route\n```\n\nA sentence after the fence.\n", "<!--\n## Route\n-->\n\nA sentence after the comment.\n", "## Route\n\nMy own notes under my own Route heading.\n"]) {
    const { dir, text } = written(t);
    fs.writeFileSync(path.join(dir, AREA), text.replace("\n## Route\n", () => `\n${own}\n## Route\n`));
    recue(dir);
    gen(dir, "--write");
    const after = read(dir, AREA);
    assert.ok(after.includes(`\n${own}\n## Route\n`), after);
    assert.equal(count(after, ROUTE_END), 1, "one generated block");
    assert.match(after, /the default, `beta`/);
    assert.equal(gen(dir).status, 0);
  }
});

test("a hand-written Route section with no end marker is kept below the generated block", (t) => {
  const dir = fixture(t);
  const old = "\n| The situation | Route |\n| --- | --- |\n| A card is ready | `alpha` |\n\n## Working beside other sessions\n\nTake the lock first.\n";
  write(dir, AREA, `---\nname: demo\ndescription: "Use at the start of demo work."\n---\n\n# demo\n\nWhat demo is for.\n\n## Route\n${old}`);
  gen(dir, "--write");
  const after = read(dir, AREA);
  assert.ok(after.endsWith(`${ROUTE_END}\n${old}`), after.slice(-400));
  assert.ok(after.includes(`\n${ROUTE_TABLE_HEAD}\n`));
  assert.equal(gen(dir).status, 0);
});

// A fence that never closes hides everything below it, the block included, so
// a block would be appended on every run. The area is refused instead.
test("an area with a code fence that never closes is refused, with the line it opens on, and nothing is written", (t) => {
  const { dir, text } = written(t);
  const broken = text.replace("\n## Route\n", () => "\n```md\nAn example that never closes.\n\n## Route\n");
  fs.writeFileSync(path.join(dir, AREA), broken);
  recue(dir);
  for (const flags of [["--write"], ["--write"], []]) {
    const result = gen(dir, ...flags);
    assert.equal(result.status, 1, flags.join(" "));
    assert.match(result.stdout, new RegExp(`^${exact(AREA)} could not be generated: ${exact(AREA)} has a code fence, opened on line 12, that is never closed`, "m"));
    assert.equal(read(dir, AREA), broken, "the area is as it was");
  }
});

// ---- the data, read as it is -------------------------------------------------

test("an area with no door.json, or one that does not parse, is refused with the reason and no stack trace, and nothing is written", (t) => {
  for (const data of [null, "{ not json"]) {
    const dir = fixture(t, null);
    if (data) write(dir, AREA_DATA, data);
    for (const flags of [[], ["--write"]]) {
      const result = gen(dir, ...flags);
      assert.equal(result.status, 1);
      assert.match(result.stdout, new RegExp(`^${exact(AREA)} could not be generated: `, "m"));
      assert.doesNotMatch(result.stdout + result.stderr, /\n\s+at /);
      assert.equal(fs.existsSync(path.join(dir, AREA)), false);
    }
  }
});

test("a route the data names and no ROUTE.md backs is read as no route, and one the data leaves out as unrouted", (t) => {
  const dir = fixture(t, { ...ROUTES, routes: { alpha: ROUTES.routes.alpha, ghost: { cue: "not there" }, "../../../../demo/.claude-plugin": { cue: "reach out of the area" } } });
  const area = readArea(dir, ONE, "demo");
  assert.deepEqual(area.routes.map((r) => [r.name, r.fm === null]), [["alpha", false], ["ghost", true], ["../../../../demo/.claude-plugin", true]]);
  assert.deepEqual(area.unrouted, ["beta"]);
});

// A description or a cue is read as the host reads it, so an escape in the
// YAML never reaches a table cell, the guide, or the character count.
test("quotes in a route's description or a cue reach the area and the guide as the host reads them", (t) => {
  const dir = fixture(t, { ...ROUTES, routes: { ...ROUTES.routes, alpha: { cue: 'the user says "start it"' } } });
  write(dir, ALPHA, skill("alpha", 'Starts "the alpha thing" from a card. Use when the user says "start it".'));
  write(dir, routeFile(ONE, "demo", "beta"), "---\nname: beta\ndescription: 'Sets beta up. Use when it''s never run here.'\n---\n\n# beta\n");
  gen(dir, "--write");
  const area = read(dir, AREA);
  assert.match(area, /^\| `alpha` \| the user says "start it" \| Use when the user says "start it"\. \|/m);
  assert.match(area, /^\| `beta` \| set beta up \| Use when it's never run here\. \|/m);
  assert.equal(parseFrontmatter(area).description, 'Does demo work in two steps. Routes are its arguments, not skills: alpha (the user says "start it"); beta (set beta up).');
  assert.ok(page(dir, "routes/demo.mdx").includes('\n| `alpha` | the user says "start it" | The agent | None |\n'));
});

test("a missing, blank, or non-string lead reads as no lead, and the description does not open with a space", (t) => {
  for (const lead of [undefined, "   ", 5, ["Does demo work."]]) {
    const dir = fixture(t, { ...ROUTES, lead });
    assert.equal(readArea(dir, ONE, "demo").lead, "", JSON.stringify(lead));
    gen(dir, "--write");
    assert.match(parseFrontmatter(read(dir, AREA)).description, /^Routes are its arguments, not skills: alpha \(/);
  }
});

test("an abbreviation's dot does not end the use-when sentence", (t) => {
  const dir = fixture(t);
  write(dir, ALPHA, skill("alpha", "Starts things, e.g. a card. Use when a card, i.e. a ready one, should start. Reads the board."));
  gen(dir, "--write");
  assert.match(read(dir, AREA), /^\| `alpha` \| start the alpha thing \| Use when a card, i\.e\. a ready one, should start\. \|/m);
});

// ---- the guide ---------------------------------------------------------------

// What the docs contract refuses in prose, each written the way the site reads
// it as text; code is left as it is, and a table cell stays one line.
test("mdxText escapes what MDX reads as code outside code, and leaves code alone", () => {
  assert.equal(mdxText("a <name> and {x} or }{"), "a &lt;name> and &#123;x&#125; or &#125;&#123;");
  assert.equal(mdxText("run `aw <id> {n}` then ``a ` <b>`` and <c>"), "run `aw <id> {n}` then ``a ` <b>`` and &lt;c>");
  assert.equal(mdxText("text\n```js\nconst a = { b: <c/> };\n```\nafter {"), "text\n```js\nconst a = { b: <c/> };\n```\nafter &#123;");
  assert.equal(mdxText("<!-- a comment --> <https://example.com> <div>"), "&lt;!-- a comment --> &lt;https://example.com> &lt;div>");
  assert.equal(mdxText("one — two—three"), "one, two, three");
  assert.equal(mdxText("an unmatched ` and {"), "an unmatched ` and &#123;");
  assert.equal(mdxText("---\ntitle: not frontmatter {x}\n---"), "---\ntitle: not frontmatter &#123;x&#125;\n---");
  assert.equal(mdxText("a | b\n  c `x|y` <d>", { cell: true }), "a \\| b c `x\\|y` &lt;d>");
});

const has = (text, line) => assert.ok(text.includes(`\n${line}\n`), `${line}\n---\n${text}`);
const headings = (text, level) => [...text.matchAll(new RegExp(`^${"#".repeat(level)} (.+)$`, "gm"))].map((m) => m[1]);
/** The line every generated page ends on. */
const GENERATED_LINE = /\nThis page is generated from .+ by `node scripts\/gen-guide\.mjs --write`; change (those files|that file), never this page, since `npm run validate` fails a copy that has drifted\.\n$/;

test("the reference index opens on what it lists and where to install, maps its pages in Cards, and routes you to each area's routes", (t) => {
  const dir = withStart(fixture(t));
  gen(dir, "--write");
  const index = page(dir, "index.mdx");
  assert.match(index, /^---\ntitle: "Reference"\ndescription: "Every route, what Protoform asks, the hooks, and the changelog\."\ntags: \[[a-z-]+(, [a-z-]+)+\]\n---\n\nThe reference lists what `/);
  assert.match(index, new RegExp(`^The reference lists what \`${ONE}\` 0\\.1\\.0 ships, .*\\[Installing\\]\\(\\.\\./guide/getting-started/installing\\.mdx\\)\\.$`, "m"));
  assert.deepEqual(headings(index, 2), ["The map", "Find an area's routes"]);
  for (const [title, href] of [["What Protoform asks", "./protoform.mdx"], ["Hooks", "./hooks.mdx"], ["Changelog", "./changelog.mdx"]]) {
    assert.match(index, new RegExp(`^<Card title="${title}" description="[^"]+\\." href="${exact(href)}" />$`, "m"), title);
  }
  has(index, "| If you want to | Read | Routes |");
  has(index, "| do demo work in two steps | [Demo routes](./routes/demo.mdx) | 2 |");
  has(index, `You never type an area: ask in plain words or type \`/protoform\`, and the agent calls the area for you.`);
  assert.doesNotMatch(index, /^## Install|Generated by|^Version /m);
  assert.match(index, GENERATED_LINE);
  assert.deepEqual(lintDocs(dir), []);
});

test("with no protoform data the index routes by each area's lead and maps no protoform page", (t) => {
  const index = page(written(t).dir, "index.mdx");
  has(index, "| Does demo work in two steps. | [Demo routes](./routes/demo.mdx) | 2 |");
  assert.doesNotMatch(index, /What Protoform asks/);
});

test("a routes page opens on what you reach for the area to do and how an agent calls a route, then tabulates the routes", (t) => {
  const dir = withStart(fixture(t));
  write(dir, `plugins/${ONE}/skills/demo/history/old-demo.md`, "# old-demo\n");
  gen(dir, "--write");
  const text = page(dir, "routes/demo.mdx");
  assert.match(text, /^---\ntitle: "Demo routes"\ndescription: "The demo area's two routes, who starts each, and what each is for\."\ntags: \[[^\]]*\bdemo\b[^\]]*\]\n---\n\n/);
  assert.match(text, new RegExp(`\n---\n\nYou reach for demo to do demo work in two steps\\. An agent calls one of its routes as \`${exact(ADDRESS)} <route>\`: .*, or \`alpha\` when none plainly does\\.\n\nAlpha starts the work; beta sets it up first, once\\.\n\n## The routes\n`));
  has(text, "| Route | What it is for | Who starts it | Arguments |");
  has(text, "| `alpha` | start the alpha thing | The agent | `<card id> [--now\\|--later]` |");
  has(text, "| `beta` | set beta up | You | None |");
  has(text, "`beta` starts only when you ask for it; the agent never starts it on its own.");
  assert.match(text, /\nThe area keeps the history of the plugin it was made from: \[old-demo\]\(https:\/\/github\.com\/protospatial\/protoform\/blob\/main\/plugins\/[\w-]+\/skills\/demo\/history\/old-demo\.md\)\.\n\nThis page is generated from /);
  assert.match(text, GENERATED_LINE);
  // The address is said once, never a route's own, and the area's name is no plugin's.
  assert.equal(count(text, ADDRESS), 1);
  assert.doesNotMatch(text, new RegExp(`/${ONE}:(alpha|beta)|\`/demo:`));
});

test("a routes page with no protoform data opens on the area's lead, and one with no person-started route has no line for them", (t) => {
  const agents = { ...ROUTES, routes: { alpha: ROUTES.routes.alpha, beta: { cue: "set beta up" } } };
  const text = page(written(t, agents).dir, "routes/demo.mdx");
  assert.match(text, /\n---\n\nDoes demo work in two steps\. An agent calls one of its routes as /);
  has(text, "| `beta` | set beta up | The agent | None |");
  assert.doesNotMatch(text, /only when you ask/);
  assert.match(page(written(t).dir, "routes/demo.mdx"), /\n`beta` starts only when you ask for it/);
});

test("a cue holding <, {, } and a pipe comes out escaped, the arguments stay code, and every page lints clean", (t) => {
  const dir = fixture(t, { ...ROUTES, routes: { ...ROUTES.routes, alpha: { cue: "start <name> with {opts} | `x|<y>`" } } });
  write(dir, ALPHA, skill("alpha", "Starts alpha. Use when ready.", 'argument-hint: "<id> {n}"\n'));
  gen(dir, "--write");
  has(page(dir, "routes/demo.mdx"), "| `alpha` | start &lt;name> with &#123;opts&#125; \\| `x\\|<y>` | The agent | `<id> {n}` |");
  assert.match(page(dir, "changelog.mdx"), /^Routes take `<card id>`; a &#123;brace&#125; and a &lt;tag> are text\.$/m);
  assert.deepEqual(lintDocs(dir), []);
});

test("the protoform page has a table per question, its label in bold, and a line for what only you start", (t) => {
  const dir = withStart(fixture(t));
  gen(dir, "--write");
  const text = page(dir, "protoform.mdx");
  assert.match(text, /^---\ntitle: "What Protoform asks"\ndescription: "The questions Protoform asks you, and the route each answer hands off to\."\ntags: \[.+\]\n---\n\nWhen you type `/);
  assert.match(text, /^When you type `\/protoform` with nothing after it in a fresh session, it asks you one question, /m);
  assert.deepEqual(headings(text, 2), ["Work it through"]);
  assert.deepEqual(headings(text, 3), [], "no heading per area");
  has(text, "You find demo under the **Work** label.");
  has(text, "| Area | You want to | It hands off to | Who starts it |");
  has(text, `| [Demo routes](./routes/demo.mdx) | start any demo work | \`${ADDRESS}\` | The agent |`);
  has(text, `|  | start the alpha thing | \`${ADDRESS} alpha\` | The agent |`);
  has(text, `|  | set beta up | \`${ADDRESS} beta\` | You |`);
  has(text, `\`beta\` starts only when you ask for it. \`${ADDRESS}\` with no route lets the agent pick the route that fits.`);
  assert.ok(!text.includes(START.areas.demo.how), "how the area works is on its routes page");
  assert.match(text, GENERATED_LINE);
});

test("the changelog page has an H2 per major version and an H3 per release, newest first, and goes stale when a line is added", (t) => {
  const { dir } = written(t);
  const text = page(dir, "changelog.mdx");
  assert.match(text, /^---\ntitle: "Changelog"\ndescription: "Every release of the plugin, newest first, as each one shipped\."\ntags: \[.+\]\n---\n\nEach release of the plugin has one entry, newest first; the current version is 0\.1\.0\. /);
  assert.deepEqual(headings(text, 2), ["Version 0"]);
  assert.deepEqual(headings(text, 3), ["0.1.0", "0.0.1"]);
  write(dir, `plugins/${ONE}/CHANGELOG.md`, CHANGES.replace("# Changelog\n\n", "# Changelog\n\n- **2.0.0**: Two.\n- **1.0.0**: One.\n"));
  assert.deepEqual(generate(dir).filter((r) => r.state !== "current").map((r) => r.rel), [`${REFERENCE}/changelog.mdx`]);
  gen(dir, "--write");
  const after = page(dir, "changelog.mdx");
  assert.deepEqual(headings(after, 2), ["Version 2", "Version 1", "Version 0"]);
  assert.deepEqual(headings(after, 3), ["2.0.0", "1.0.0", "0.1.0", "0.0.1"]);
  assert.match(after, /the current version is 2\.0\.0\./);
  assert.match(after, /\n### 2\.0\.0\n\nTwo\.\n/);
  assert.match(after, GENERATED_LINE);
});

test("a matcher that only names things runs on that list of names, and any other matcher is shown as written", () => {
  assert.equal(runsOn(undefined), "Every time");
  assert.equal(runsOn(""), "Every time");
  assert.equal(runsOn("startup|resume|clear"), "`startup`, `resume`, `clear`");
  assert.equal(runsOn("^(Write|Edit|MultiEdit)$"), "`Write`, `Edit`, `MultiEdit`");
  assert.equal(runsOn("Bash"), "`Bash`");
  assert.equal(runsOn("^(Agent|mcp__ccd_session__start_session)$"), "`Agent`, `mcp__ccd_session__start_session`");
  assert.equal(runsOn("Bash|mcp__protoform__(move_task|plan_task)"), "`Bash\\|mcp__protoform__(move_task\\|plan_task)`");
  assert.equal(runsOn("Edit.*"), "`Edit.*`");
});

const node = (file) => `command -v node >/dev/null 2>&1 || exit 0; node "\${CLAUDE_PLUGIN_ROOT}/${file}"`;
const MORE_HOOKS = {
  hooks: {
    Stop: [{ hooks: [{ type: "command", command: node("skills/demo/hooks/stop.mjs") }] }],
    Notification: [{ hooks: [{ type: "command", command: node("skills/demo/hooks/notify.mjs") }] }],
    PostToolUse: [{ matcher: "mcp__demo__(a|b)", hooks: [{ type: "command", command: node("skills/demo/hooks/after.mjs") }] }],
    PreToolUse: [{ matcher: "^(Write|Edit)$", hooks: [{ type: "command", command: node("skills/demo/hooks/guard.mjs") }] }],
    SubagentStart: [{ hooks: [{ type: "command", command: node("hooks/session-start.mjs") }] }],
    SessionStart: [
      { matcher: "startup|resume", hooks: [{ type: "command", command: `command -v node >/dev/null 2>&1 || { echo '{"systemMessage":"Node is missing, so the hooks are off."}'; exit 0; }; node "\${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs"` }] },
      { matcher: "startup|resume", hooks: [{ type: "command", command: node("hooks/briefing.mjs") }] },
    ],
  },
  modules: ["../skills/demo/hooks/register.mjs"],
};

test("hooks.mdx groups its commands by the moment they run, with an Other events section so no event is lost, and the modules last", (t) => {
  const dir = fixture(t);
  write(dir, `plugins/${ONE}/hooks/hooks.json`, JSON.stringify(MORE_HOOKS));
  gen(dir, "--write");
  const text = page(dir, "hooks.mdx");
  assert.match(text, /^---\ntitle: "Hooks"\ndescription: "What runs at each session event, which script runs it, and who owns it\."\ntags: \[.+\]\n---\n\nThe plugin runs seven commands across six session events and loads one module into the host\. /);
  assert.match(text, /\n\nThe plugin runs .*Two commands speak for every area at once: `hooks\/session-start\.mjs` prints each area's critical lines and `hooks\/briefing\.mjs` the session briefing\./);
  assert.deepEqual(headings(text, 2), ["When a session or subagent starts", "Before and after a tool call", "When a turn or subagent stops", "Other events", "Modules loaded into the host"]);
  has(text, "| Event | Runs on | Script | Owner |");
  has(text, "| SessionStart | `startup`, `resume` | `hooks/session-start.mjs` | the plugin |");
  has(text, "| SubagentStart | Every time | `hooks/session-start.mjs` | the plugin |");
  has(text, "| PreToolUse | `Write`, `Edit` | `skills/demo/hooks/guard.mjs` | demo |");
  has(text, "| PostToolUse | `mcp__demo__(a\\|b)` | `skills/demo/hooks/after.mjs` | demo |");
  has(text, "| Stop | Every time | `skills/demo/hooks/stop.mjs` | demo |");
  has(text, "| `skills/demo/hooks/register.mjs` | demo |");
  // Within a section, events keep the moment's order: before a tool call, then after.
  assert.ok(text.indexOf("| PreToolUse |") < text.indexOf("| PostToolUse |"));
  const other = text.indexOf("## Other events");
  assert.ok(other < text.indexOf("| Notification | Every time | `skills/demo/hooks/notify.mjs` | demo |") && text.indexOf("| Notification |") < text.indexOf("## Modules"));
  has(text, 'Only the SessionStart run of `hooks/session-start.mjs` speaks when Node is missing: it shows "Node is missing, so the hooks are off." The briefing runs on SessionStart only, so a subagent gets the critical lines and not the briefing.');
  has(text, "A PreToolUse command can refuse the call before it runs; a PostToolUse command sees only what already happened.");
  assert.match(text, GENERATED_LINE);
});

test("hooks.mdx with every command quiet and no briefing says neither, and names only the shared command it has", (t) => {
  const text = page(written(t).dir, "hooks.mdx");
  assert.match(text, /\n\nThe plugin runs two commands across two session events and loads one module into the host\. /);
  assert.match(text, /One command speaks for every area at once: `hooks\/session-start\.mjs` prints each area's critical lines\./);
  assert.doesNotMatch(text, /speaks when Node is missing|briefing/);
  assert.deepEqual(headings(text, 2), ["When a session or subagent starts", "When a turn or subagent stops", "Modules loaded into the host"]);
});

test("hooks.mdx shows the figure of a session where the repo has it, its counts read from the map, and no figure where it does not", (t) => {
  const dir = fixture(t);
  write(dir, `plugins/${ONE}/hooks/hooks.json`, JSON.stringify(MORE_HOOKS));
  gen(dir, "--write");
  assert.doesNotMatch(page(dir, "hooks.mdx"), /<Figure/);
  write(dir, "docs/assets/figures/hooks-along-a-session.gif", "gif");
  gen(dir, "--write");
  const text = page(dir, "hooks.mdx");
  const figure = /^<Figure src="\.\.\/assets\/figures\/hooks-along-a-session\.gif" alt="([^"]+)" caption="([^"]+)" \/>$/m.exec(text);
  assert.ok(figure, "the page has the figure");
  assert.match(figure[1], /two at SessionStart, .*one at Stop/);
  assert.ok(text.indexOf("The plugin runs") < figure.index && figure.index < text.indexOf("## When a session"), "under the opening, before the first table");
});

test("the version on the index page is the manifest's", (t) => {
  const { dir } = written(t);
  write(dir, `plugins/${ONE}/.claude-plugin/plugin.json`, JSON.stringify({ name: ONE, version: "7.7.7", description: "The one plugin." }));
  gen(dir, "--write");
  assert.match(page(dir, "index.mdx"), new RegExp(`^The reference lists what \`${ONE}\` 7\\.7\\.7 ships`, "m"));
});

test("every generated page carries three to seven tags, a routes page its area's name among them", (t) => {
  const dir = withStart(fixture(t));
  gen(dir, "--write");
  const pages = docsTargets(dir).map((p) => p.rel).filter((rel) => rel.endsWith(".mdx"));
  assert.equal(pages.length, 5);
  for (const rel of pages) {
    const tags = /^tags: (.*)$/m.exec(read(dir, rel))?.[1];
    assert.ok(tags, `${rel} has tags`);
    assert.equal(tagsProblem(tags), null, rel);
  }
  assert.match(page(dir, "routes/demo.mdx"), /^tags: \[[^\]]*\bdemo\b/m);
});

test("every page the generator writes meets the style profile", (t) => {
  for (const dir of [withStart(fixture(t)), fixture(t)]) {
    write(dir, `plugins/${ONE}/hooks/hooks.json`, JSON.stringify(MORE_HOOKS));
    gen(dir, "--write");
    const pages = docsTargets(dir).map((p) => p.rel).filter((rel) => rel.endsWith(".mdx"));
    assert.deepEqual(lintProfile(dir, pages).map((f) => `${f.file}:${f.line}: ${f.message}`), []);
  }
});

// ---- the entry skill ----------------------------------------------------------

// The entry skill belongs to the one plugin. A group may name only its areas.
const entryFixture = (t, data) => {
  const dir = tempDir(t, "gen-entry-");
  const home = `plugins/${ENTRY_PLUGIN}`;
  write(dir, ".claude-plugin/marketplace.json", JSON.stringify({ name: "fixture-market", owner: { name: "test" }, plugins: [
    { name: ENTRY_PLUGIN, source: `./${home}`, description: "Every area in one plugin.", category: "testing" },
  ] }));
  write(dir, `plugins/${ENTRY_PLUGIN}/.claude-plugin/plugin.json`, JSON.stringify({ name: ENTRY_PLUGIN, version: "0.1.0", description: "The one plugin." }));
  write(dir, routeFile(ENTRY_PLUGIN, "demo", "alpha"), skill("alpha", "Starts alpha. Use when a card is ready."));
  write(dir, routeFile(ENTRY_PLUGIN, "demo", "beta"), skill("beta", "Sets beta up. Use when asked."));
  write(dir, areaData(ENTRY_PLUGIN, "demo"), JSON.stringify(ROUTES));
  // A skill of the plugin that holds no routes/ is no area: a use never hands off to it.
  write(dir, `${home}/skills/plain/SKILL.md`, skill("plain", "A plain skill.", "user-invocable: false\n"));
  write(dir, `${home}/skills/protoform/protoform.json`, JSON.stringify(data));
  return dir;
};

test("a use is read against its area: a route of it, or the area named alone, by the address that reaches it; a skill that is no area reaches nothing", (t) => {
  const dir = entryFixture(t, {
    groups: [{ title: "Work", header: "Work", areas: ["demo", "plain"] }],
    areas: {
      demo: { cue: "do demo work", how: "Two steps.", uses: [{ want: "start any demo work", to: "demo" }, { want: "start alpha", to: "alpha" }, { want: "set beta up", to: "beta" }, { want: "a route that is not there", to: "ghost" }] },
      plain: { cue: "do gamma", how: "No area.", uses: [{ want: "run gamma", to: "gamma" }, { want: "the skill itself", to: "plain" }] },
    },
  });
  const entry = readEntry(dir);
  assert.deepEqual(entry.areas.map((a) => a.name), ["demo", "plain"]);
  const one = `/${ENTRY_PLUGIN}:demo`;
  assert.deepEqual(entry.areas[0].uses.map((u) => [u.address, u.found, u.person]), [[one, true, false], [`${one} alpha`, true, false], [`${one} beta`, true, true], [`${one} ghost`, false, false]]);
  const plain = `/${ENTRY_PLUGIN}:plain`;
  assert.deepEqual(entry.areas[1].uses.map((u) => [u.address, u.found, u.person]), [[`${plain} gamma`, false, false], [plain, false, false]]);
  assert.deepEqual(entry.unknown, []);
});
