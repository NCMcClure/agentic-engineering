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
import { lintDocs } from "../../docs-lint.mjs";
import { ENTRY_PLUGIN, REFERENCE, ROUTE_END, ROUTE_TABLE_HEAD, areaData, areaFile, areas, generate, generated, mdxText, readArea, readEntry, routeFile, routeNames } from "../../gen-guide.mjs";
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
  return dir;
}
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
  assert.equal(found.length, 8);
  const index = read(REPO, `${REFERENCE}/index.mdx`);
  for (const { plugin, area } of found) {
    const text = read(REPO, `${REFERENCE}/routes/${area}.mdx`);
    assert.ok(index.includes(`| [${area}](./routes/${area}.mdx) | ${routeNames(REPO, plugin, area).length} |`), area);
    for (const route of routeNames(REPO, plugin, area)) assert.ok(text.includes(`\`/${plugin}:${area} ${route}`), `${area} ${route}`);
    // An area was a plugin once, and the page gives no address under that name.
    assert.equal(text.includes(`\`/${area}:`), false, `an address under ${area}`);
  }
  const catalog = JSON.parse(read(REPO, ".claude-plugin/marketplace.json"));
  assert.match(index, new RegExp(`^Install it with \`/plugin marketplace add NCMcClure/agentic-engineering\` then \`/plugin install ${ONE}@${catalog.name}\``, "m"));
  assert.deepEqual(JSON.parse(read(REPO, `${REFERENCE}/routes/meta.json`)).pages, readEntry(REPO).groups.flatMap((g) => g.areas));
});

// A later change that breaks a page fails here, not only in the slow gate.
test("this checkout's docs tree meets the docs contract", () => {
  assert.ok(fs.existsSync(path.join(REPO, "docs/meta.json")), "the tree is live");
  assert.deepEqual(lintDocs(REPO).map((f) => `${f.file}:${f.line}: ${f.message}`), []);
});

test("the committed changelog page carries every version of CHANGELOG.md, newest first, and hooks.mdx every command of hooks.json", () => {
  const versions = [...read(REPO, `plugins/${ONE}/CHANGELOG.md`).matchAll(/^- \*\*([^*]+)\*\*/gm)].map((m) => m[1]);
  assert.ok(versions.length > 10);
  assert.deepEqual([...read(REPO, `${REFERENCE}/changelog.mdx`).matchAll(/^## (.+)$/gm)].map((m) => m[1]), versions);
  const hooks = read(REPO, `${REFERENCE}/hooks.mdx`);
  const map = JSON.parse(read(REPO, `plugins/${ONE}/hooks/hooks.json`));
  for (const [event, groups] of Object.entries(map.hooks)) for (const g of groups) for (const h of g.hooks) {
    const script = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)"/.exec(h.command)[1];
    assert.ok(hooks.includes(`| ${event} | ${g.matcher ? `\`${g.matcher.replaceAll("|", "\\|")}\`` : "every"} | \`${script}\` |`), `${event} ${script}`);
  }
});

// ---- areas -----------------------------------------------------------------

test("an area is a skill directory of the one plugin that holds routes/, and a route a directory there with a ROUTE.md", (t) => {
  const dir = fixture(t);
  write(dir, `plugins/${ONE}/skills/demo/routes/empty/notes.md`, "No ROUTE.md, so no route.\n");
  // A skill with no routes/ is no area, and neither is anything in another directory.
  write(dir, `plugins/${ONE}/skills/start-here/SKILL.md`, skill("start-here", "Use when a person asks what is here."));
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
  assert.ok(page(dir, "routes/demo.mdx").includes(`\n| \`${ADDRESS} alpha\` | by the agent | Starts "the alpha thing" from a card. Use when the user says "start it". |\n`));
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

test("the reference index names the plugin to install and its version, and each area's page lists its routes by an agent's address", (t) => {
  const { dir } = written(t);
  const index = page(dir, "index.mdx");
  const has = (text, line) => assert.ok(text.includes(`\n${line}\n`), line);
  assert.match(index, /^---\ntitle: "Reference"\ndescription: ".+"\n---\n\nGenerated by `node scripts\/gen-guide\.mjs --write` from /);
  assert.match(index, new RegExp(`^Install it with \`/plugin marketplace add NCMcClure/agentic-engineering\` then \`/plugin install ${ONE}@fixture-market\`\\. A person types one skill, \`/${ONE}:start-here\`, or says what they want in plain words`, "m"));
  has(index, "Version 0.1.0.");
  has(index, "| [demo](./routes/demo.mdx) | 2 | Does demo work in two steps. |");
  const routes = page(dir, "routes/demo.mdx");
  assert.match(routes, /^---\ntitle: "demo"\ndescription: ".+"\n---\n\nGenerated by `node scripts\/gen-guide\.mjs --write` from /);
  has(routes, "| An agent's address | Started | When |");
  assert.match(routes, new RegExp(`^\\| \`${exact(ADDRESS)} alpha <card id> \\[--now\\\\\\|--later\\]\` \\| by the agent \\| Starts the alpha thing from a card\\. .* \\|$`, "m"));
  assert.match(routes, new RegExp(`^\\| \`${exact(ADDRESS)} beta\` \\| when you ask for it \\| Sets beta up in a project\\. .* \\|$`, "m"));
  // A route is never an address of its own, and the area's name is no plugin's.
  assert.doesNotMatch(routes + index, new RegExp(`/${ONE}:(alpha|beta)|demo@fixture-market|\`/demo:`));
  assert.deepEqual(JSON.parse(page(dir, "routes/meta.json")), { title: "Routes", pages: ["demo"] });
  assert.deepEqual(lintDocs(dir), []);
});

test("a route description holding <, {, } and a pipe comes out escaped, and every page lints clean", (t) => {
  const dir = fixture(t);
  write(dir, ALPHA, skill("alpha", "Starts <name> with {opts} | `x|<y>`. Use when a <card> is {ready}.", 'argument-hint: "<id> {n}"\n'));
  gen(dir, "--write");
  assert.match(page(dir, "routes/demo.mdx"), /^\| `\S+ alpha <id> \{n\}` \| by the agent \| Starts &lt;name> with &#123;opts&#125; \\\| `x\\\|<y>`\. Use when a &lt;card> is &#123;ready&#125;\. \|$/m);
  assert.match(page(dir, "changelog.mdx"), /^Routes take `<card id>`; a &#123;brace&#125; and a &lt;tag> are text\.$/m);
  assert.deepEqual(lintDocs(dir), []);
});

test("the changelog page lists every version, newest first, and goes stale when a line is added", (t) => {
  const { dir } = written(t);
  assert.deepEqual([...page(dir, "changelog.mdx").matchAll(/^## (.+)$/gm)].map((m) => m[1]), ["0.1.0", "0.0.1"]);
  write(dir, `plugins/${ONE}/CHANGELOG.md`, CHANGES.replace("# Changelog\n\n", "# Changelog\n\n- **0.2.0**: Newer.\n"));
  assert.deepEqual(generate(dir).filter((r) => r.state !== "current").map((r) => r.rel), [`${REFERENCE}/changelog.mdx`]);
  gen(dir, "--write");
  assert.deepEqual([...page(dir, "changelog.mdx").matchAll(/^## (.+)$/gm)].map((m) => m[1]), ["0.2.0", "0.1.0", "0.0.1"]);
});

test("hooks.mdx lists every command of hooks.json with the area that owns it, and the modules", (t) => {
  const { dir } = written(t);
  const text = page(dir, "hooks.mdx");
  has(text, "| SessionStart | `startup\\|resume` | `hooks/session-start.mjs` | the plugin |");
  has(text, "| Stop | every | `skills/demo/hooks/stop.mjs` | demo |");
  has(text, "| `skills/demo/hooks/register.mjs` | demo |");
  function has(s, line) { assert.ok(s.includes(`\n${line}\n`), `${line}\n---\n${s}`); }
});

test("the version on the index page is the manifest's", (t) => {
  const { dir } = written(t);
  write(dir, `plugins/${ONE}/.claude-plugin/plugin.json`, JSON.stringify({ name: ONE, version: "7.7.7", description: "The one plugin." }));
  gen(dir, "--write");
  assert.match(page(dir, "index.mdx"), /^Version 7\.7\.7\.$/m);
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
  write(dir, `${home}/skills/start-here/start-here.json`, JSON.stringify(data));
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
