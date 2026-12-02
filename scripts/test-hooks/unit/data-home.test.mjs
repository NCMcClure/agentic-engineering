// plugins/agentic-engineering/lib/data-home.mjs: where an area keeps what outlives an
// update, and the one-time copy of what it kept as a plugin of its own. Every
// directory here is a throwaway: the person's own data is never read.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FORMER_NAMES, KNOWN_ORIGINS, areaHome, formerHome, inherit, previousHome, renamedHome } from "../../../plugins/agentic-engineering/lib/data-home.mjs";
import { tempDir, write } from "./helpers.mjs";

const MARKET = "agentic-engineering";
// The plugin's name before 2.0.0, whose data directory is carried over.
const PREVIOUS = "agent" + "craft";
/** A `plugins/data` folder as the host lays one out: this plugin's directory, and where an area's own one was. */
function machine(t, market = MARKET) {
  const data = path.join(tempDir(t, "data-home-"), "plugins", "data");
  const current = path.join(data, `agentic-engineering-${market}`);
  return { data, current, env: { CLAUDE_PLUGIN_DATA: current }, former: (area) => path.join(data, `${area}-${market}`), previous: (area) => path.join(data, `${PREVIOUS}-${market}`, area), home: (area) => path.join(current, area) };
}
/** Every file under `dir`, with forward slashes, and what it holds. */
const tree = (dir) => Object.fromEntries((fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }) : []).map(String)
  .filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => [f.split(path.sep).join("/"), fs.readFileSync(path.join(dir, f), "utf8")]).sort());

test("an area's home is a folder of its own in the plugin's data directory", (t) => {
  const m = machine(t);
  assert.equal(areaHome("write-like-me", m.env), path.join(m.current, "write-like-me"));
  assert.equal(areaHome("picture-this", m.env), path.join(m.current, "picture-this"));
  assert.equal(areaHome("picture-this", { CLAUDE_PLUGIN_DATA: "relative/data" }), path.resolve("relative/data", "picture-this"));
  assert.equal(fs.existsSync(m.current), false, "naming a home makes nothing");
  for (const env of [{}, { CLAUDE_PLUGIN_DATA: "" }, { CLAUDE_PLUGIN_DATA: "  " }]) {
    assert.throws(() => areaHome("write-like-me", env), /write-like-me: CLAUDE_PLUGIN_DATA is not set/);
  }
});

test("the directory an area had as a plugin of its own is beside this plugin's, in the same marketplace", (t) => {
  const m = machine(t);
  assert.equal(formerHome("write-like-me", m.env), path.join(m.data, `write-like-me-${MARKET}`));
  const fork = machine(t, "a-fork");
  assert.equal(formerHome("picture-this", fork.env), path.join(fork.data, "picture-this-a-fork"));
  // A trailing separator is the same directory.
  assert.equal(formerHome("write-like-me", { CLAUDE_PLUGIN_DATA: m.current + path.sep }), path.join(m.data, `write-like-me-${MARKET}`));
  // A data directory that is not named for this plugin (a test's, a person's override) says nothing about a marketplace.
  for (const data of [path.join(m.data, "somewhere"), path.join(m.data, "agentic-engineering"), path.join(m.data, `write-like-me-${MARKET}`), "", undefined]) {
    assert.equal(formerHome("write-like-me", { CLAUDE_PLUGIN_DATA: data }), null, String(data));
  }
});

test("the directory the plugin had under its previous name holds the area's folder, in the same marketplace", (t) => {
  const m = machine(t);
  assert.equal(previousHome("write-like-me", m.env), path.join(m.data, `${PREVIOUS}-${MARKET}`, "write-like-me"));
  const fork = machine(t, "a-fork");
  assert.equal(previousHome("picture-this", fork.env), path.join(fork.data, `${PREVIOUS}-a-fork`, "picture-this"));
  for (const data of [path.join(m.data, "somewhere"), path.join(m.data, "agentic-engineering"), "", undefined]) {
    assert.equal(previousHome("write-like-me", { CLAUDE_PLUGIN_DATA: data }), null, String(data));
  }
});

test("data the 1.x plugin wrote is copied into the area's home once, and never over anything", (t) => {
  const m = machine(t);
  const from = m.previous("write-like-me");
  write(from, "observations.jsonl", '{"label": "tone"}\n');
  write(from, "samples/emails/one.md", "a sample\n");
  write(m.previous("picture-this"), "kit/package.json", "{}\n");
  const before = tree(from);
  assert.deepEqual(inherit("write-like-me", m.env), ["observations.jsonl", "samples"]);
  assert.deepEqual(tree(m.home("write-like-me")), before);
  assert.deepEqual(tree(from), before, "a copy: nothing is moved");
  assert.deepEqual(fs.readdirSync(m.current), ["write-like-me"], "and no other area's folder is made");
  // A second run, with the old plugin still writing, copies nothing and overwrites nothing.
  write(m.home("write-like-me"), "observations.jsonl", "kept\n");
  write(from, "later.md", "later\n");
  assert.deepEqual(inherit("write-like-me", m.env), []);
  assert.equal(fs.readFileSync(path.join(m.home("write-like-me"), "observations.jsonl"), "utf8"), "kept\n");
  assert.equal(fs.existsSync(path.join(m.home("write-like-me"), "later.md")), false);
});

test("the previous plugin's data wins over an area's own old directory, and either is used alone", (t) => {
  const both = machine(t);
  write(both.previous("write-like-me"), "observations.jsonl", "from the 1.x plugin\n");
  write(both.former("write-like-me"), "observations.jsonl", "from the area's own plugin\n");
  assert.deepEqual(inherit("write-like-me", both.env), ["observations.jsonl"]);
  assert.deepEqual(tree(both.home("write-like-me")), { "observations.jsonl": "from the 1.x plugin\n" });

  const alone = machine(t);
  fs.mkdirSync(alone.previous("write-like-me"), { recursive: true });
  write(alone.former("write-like-me"), "changelog.md", "# Changelog\n");
  assert.deepEqual(inherit("write-like-me", alone.env), ["changelog.md"], "an empty previous folder falls through to the area's own");
});

test("what an area kept as a plugin of its own is copied into its home, and the old directory is left as it was", (t) => {
  const m = machine(t);
  const from = m.former("write-like-me");
  write(from, "observations.jsonl", '{"label": "tone"}\n');
  write(from, "changelog.md", "# Changelog\n");
  write(from, "samples/emails/one.md", "a sample\n");
  write(from, "state/last-refined", "1700000000.5");
  const before = tree(from);
  assert.deepEqual(inherit("write-like-me", m.env), ["changelog.md", "observations.jsonl", "samples", "state"]);
  assert.deepEqual(tree(m.home("write-like-me")), before);
  assert.deepEqual(tree(from), before, "a copy: nothing is moved");
  assert.deepEqual(fs.readdirSync(m.current), ["write-like-me"], "and no other area's folder is made");
});

test("the copy is made once: a second run, and a home that already holds anything, copy nothing and overwrite nothing", (t) => {
  const m = machine(t);
  const from = m.former("write-like-me");
  write(from, "observations.jsonl", "old\n");
  assert.deepEqual(inherit("write-like-me", m.env), ["observations.jsonl"]);
  // The area goes on working in its home, and the old plugin, still installed, in its own.
  write(m.home("write-like-me"), "observations.jsonl", "old\nnew\n");
  write(from, "observations.jsonl", "old\nwritten by the old plugin since\n");
  write(from, "samples/later.md", "later\n");
  assert.deepEqual(inherit("write-like-me", m.env), []);
  assert.deepEqual(tree(m.home("write-like-me")), { "observations.jsonl": "old\nnew\n" });

  // A home the area made first, with nothing the old directory has, is still the area's: nothing is merged into it.
  const fresh = machine(t);
  write(fresh.former("write-like-me"), "observations.jsonl", "old\n");
  fs.mkdirSync(path.join(fresh.home("write-like-me"), "state"), { recursive: true });
  assert.deepEqual(inherit("write-like-me", fresh.env), []);
  assert.deepEqual(tree(fresh.home("write-like-me")), {});
  assert.deepEqual(fs.readdirSync(fresh.home("write-like-me")), ["state"]);
});

test("with nothing to copy it does nothing, and makes no folder", (t) => {
  const none = machine(t);
  assert.deepEqual(inherit("write-like-me", none.env), []);
  assert.equal(fs.existsSync(none.data), false, "no old directory: nothing is made");

  const empty = machine(t);
  fs.mkdirSync(empty.former("write-like-me"), { recursive: true });
  assert.deepEqual(inherit("write-like-me", empty.env), []);
  assert.equal(fs.existsSync(empty.current), false, "an empty old directory: nothing is made");

  // Another area's old directory is not this one's.
  const other = machine(t);
  write(other.former("picture-this"), "kit/package.json", "{}\n");
  assert.deepEqual(inherit("write-like-me", other.env), []);
  assert.equal(fs.existsSync(other.current), false);

  // A data directory that names no marketplace has no old directory to look in.
  const loose = path.join(tempDir(t, "data-home-"), "data");
  write(path.join(path.dirname(loose), "write-like-me-data"), "observations.jsonl", "x\n");
  assert.deepEqual(inherit("write-like-me", { CLAUDE_PLUGIN_DATA: loose }), []);
  assert.equal(fs.existsSync(loose), false);
  // And with no data directory at all there is nothing to copy from or to.
  for (const env of [{}, { CLAUDE_PLUGIN_DATA: "" }]) assert.deepEqual(inherit("write-like-me", env), []);
});

test("loading the module reads and writes nothing", () => {
  const source = fs.readFileSync(new URL("../../../plugins/agentic-engineering/lib/data-home.mjs", import.meta.url), "utf8");
  // Nothing at the top level but imports, constants and functions: no call to fs outside a function body.
  const top = source.split("\n").filter((line) => /^\S/.test(line) && !/^(\/\/|\/\*| \*|import |export (function|const)|const |function |\}|\))/.test(line));
  assert.deepEqual(top, []);
  assert.doesNotMatch(source, /process\.env\.(?!CLAUDE_PLUGIN_DATA)/);
});

// An area renamed when the areas were regrouped: writing was write-like-me,
// harness keeps what workflow-studio kept, and docs what picture-this kept. Its new folder is filled once
// from where its data was, and never over anything.
test("a renamed area names the areas its data was kept under", () => {
  assert.deepEqual(FORMER_NAMES, { writing: ["write-like-me"], harness: ["workflow-studio"], docs: ["picture-this"] });
  assert.equal(renamedHome("write-like-me", { CLAUDE_PLUGIN_DATA: "data" }), path.resolve("data", "write-like-me"));
  for (const env of [{}, { CLAUDE_PLUGIN_DATA: "" }]) assert.equal(renamedHome("write-like-me", env), null);
});

test("a renamed area copies its old folder in this plugin's directory first, then the previous plugin's, then its own old plugin's", (t) => {
  const all = machine(t);
  write(all.home("write-like-me"), "observations.jsonl", "from this plugin, before the rename\n");
  write(all.previous("write-like-me"), "observations.jsonl", "from the 1.x plugin\n");
  write(all.former("write-like-me"), "observations.jsonl", "from the area's own plugin\n");
  assert.deepEqual(inherit("writing", all.env), ["observations.jsonl"]);
  assert.deepEqual(tree(all.home("writing")), { "observations.jsonl": "from this plugin, before the rename\n" });
  assert.deepEqual(tree(all.home("write-like-me")), { "observations.jsonl": "from this plugin, before the rename\n" }, "a copy: the old folder is left as it was");

  const previous = machine(t);
  write(previous.previous("write-like-me"), "changelog.md", "# 1.x\n");
  write(previous.former("write-like-me"), "changelog.md", "# own\n");
  assert.deepEqual(inherit("writing", previous.env), ["changelog.md"]);
  assert.deepEqual(tree(previous.home("writing")), { "changelog.md": "# 1.x\n" });

  const own = machine(t);
  write(own.former("workflow-studio"), "app/.install-stamp", "abc");
  assert.deepEqual(inherit("harness", own.env), ["app"]);
  assert.deepEqual(tree(own.home("harness")), { "app/.install-stamp": "abc" });
});

test("a renamed area copies once, never over its own folder, and never from its new name's old directories", (t) => {
  const m = machine(t);
  write(m.home("workflow-studio"), "app/.install-stamp", "old");
  assert.deepEqual(inherit("harness", m.env), ["app"]);
  write(m.home("harness"), "app/.install-stamp", "new");
  write(m.home("workflow-studio"), "later.md", "later\n");
  assert.deepEqual(inherit("harness", m.env), []);
  assert.deepEqual(tree(m.home("harness")), { "app/.install-stamp": "new" });

  // A plugin of its own named like the new area was never this area's.
  const stranger = machine(t);
  write(stranger.former("writing"), "observations.jsonl", "someone else's\n");
  write(stranger.previous("writing"), "observations.jsonl", "someone else's\n");
  assert.deepEqual(inherit("writing", stranger.env), []);
  assert.equal(fs.existsSync(stranger.current), false);
});

test("the areas with a data folder copy their old data on first use", () => {
  const source = (rel) => fs.readFileSync(new URL(`../../../plugins/agentic-engineering/${rel}`, import.meta.url), "utf8");
  for (const [area, rel] of [["writing", "skills/writing/scripts/wlm/paths.mjs"], ["harness", "skills/harness/scripts/launch-studio.mjs"], ["docs", "skills/docs/scripts/lib/home.mjs"], ["design", "skills/design/scripts/lib/system.mjs"]]) {
    const text = source(rel);
    assert.match(text, /\binherit\(AREA\b/, `${rel} calls inherit`);
    assert.match(text, new RegExp(`const AREA = "${area}"`), `${rel} keeps its data under ${area}`);
  }
});

test("docs copies the figure studio picture-this kept, once, and pt finds it there", async (t) => {
  const m = machine(t);
  write(m.home("picture-this"), "studio/.install-stamp", "abc");
  const { dataHome } = await import("../../../plugins/agentic-engineering/skills/docs/scripts/lib/home.mjs");
  assert.equal(dataHome(m.env), m.home("docs"));
  assert.deepEqual(tree(m.home("docs")), { "studio/.install-stamp": "abc" });
  assert.deepEqual(tree(m.home("picture-this")), { "studio/.install-stamp": "abc" }, "a copy: the old folder is left as it was");
});

// The same plugin installed from another origin: the catalog's copy, and the
// one Anthropic's plugin directory installs (`synced`). The host names each
// copy's data directory for its origin, so a person who moves from one to
// the other finds the area's folder under the other name.
test("the origins this plugin is known to install from are the catalog's and the directory's", () => {
  assert.deepEqual(KNOWN_ORIGINS, [MARKET, "synced"]);
});

test("data the catalog's copy kept is copied into a directory install's home once, and the reverse", (t) => {
  const m = machine(t, "synced");
  const catalog = path.join(m.data, `agentic-engineering-${MARKET}`);
  write(path.join(catalog, "design"), "profile.json", '{"source": "catalog"}\n');
  write(path.join(catalog, "writing"), "samples/one.md", "a sample\n");
  assert.deepEqual(inherit("design", m.env), ["profile.json"]);
  assert.deepEqual(tree(m.home("design")), { "profile.json": '{"source": "catalog"}\n' });
  assert.deepEqual(inherit("writing", m.env), ["samples"]);
  assert.deepEqual(tree(path.join(catalog, "design")), { "profile.json": '{"source": "catalog"}\n' }, "a copy: the source is left as it was");
  write(path.join(catalog, "design"), "later.json", "{}\n");
  assert.deepEqual(inherit("design", m.env), [], "once");
  assert.equal(fs.existsSync(path.join(m.home("design"), "later.json")), false);

  const back = machine(t);
  write(path.join(back.data, "agentic-engineering-synced", "writing"), "observations.jsonl", "from the directory install\n");
  assert.deepEqual(inherit("writing", back.env), ["observations.jsonl"]);
  assert.deepEqual(tree(back.home("writing")), { "observations.jsonl": "from the directory install\n" });
});

test("the other origin's copy of this plugin wins over an older plugin name's leftovers, and this directory's own old folder wins over both", (t) => {
  const m = machine(t, "synced");
  const catalog = path.join(m.data, `agentic-engineering-${MARKET}`);
  write(path.join(catalog, "writing"), "observations.jsonl", "the catalog's copy\n");
  write(path.join(m.data, `${PREVIOUS}-synced`, "write-like-me"), "observations.jsonl", "the plugin's previous name\n");
  write(m.former("write-like-me"), "observations.jsonl", "the area's own plugin\n");
  assert.deepEqual(inherit("writing", m.env), ["observations.jsonl"]);
  assert.deepEqual(tree(m.home("writing")), { "observations.jsonl": "the catalog's copy\n" });

  // The other origin under the area's old name comes after its new one there, and still before an older plugin name.
  const renamed = machine(t, "synced");
  write(path.join(renamed.data, `agentic-engineering-${MARKET}`, "write-like-me"), "changelog.md", "# the catalog's, before the rename\n");
  write(renamed.former("write-like-me"), "changelog.md", "# own\n");
  assert.deepEqual(inherit("writing", renamed.env), ["changelog.md"]);
  assert.deepEqual(tree(renamed.home("writing")), { "changelog.md": "# the catalog's, before the rename\n" });
  const both = machine(t, "synced");
  write(path.join(both.data, `agentic-engineering-${MARKET}`, "write-like-me"), "changelog.md", "# old name\n");
  write(path.join(both.data, `agentic-engineering-${MARKET}`, "writing"), "changelog.md", "# new name\n");
  assert.deepEqual(inherit("writing", both.env), ["changelog.md"]);
  assert.deepEqual(tree(both.home("writing")), { "changelog.md": "# new name\n" });

  const own = machine(t, "synced");
  write(own.home("write-like-me"), "changelog.md", "# this directory, before the rename\n");
  write(path.join(own.data, `agentic-engineering-${MARKET}`, "writing"), "changelog.md", "# the catalog's\n");
  assert.deepEqual(inherit("writing", own.env), ["changelog.md"]);
  assert.deepEqual(tree(own.home("writing")), { "changelog.md": "# this directory, before the rename\n" });
});

test("a directory that only looks like another origin's, and any copy under an unknown origin, are never read", (t) => {
  // `agentic-engineering-x-y` is not this plugin under a known origin: it belongs to something else.
  const m = machine(t);
  write(path.join(m.data, "agentic-engineering-x-y", "design"), "profile.json", "someone else's\n");
  write(path.join(m.data, "agentic-engineering-synced-fork", "design"), "profile.json", "someone else's\n");
  assert.deepEqual(inherit("design", m.env), []);
  assert.equal(fs.existsSync(m.current), false);

  // Running under an origin nobody listed, no other origin's copy is read.
  const unknown = machine(t, "a-fork");
  write(path.join(unknown.data, `agentic-engineering-${MARKET}`, "design"), "profile.json", "the catalog's\n");
  write(path.join(unknown.data, "agentic-engineering-synced", "design"), "profile.json", "the directory's\n");
  assert.deepEqual(inherit("design", unknown.env), []);
  assert.equal(fs.existsSync(unknown.current), false);
});
