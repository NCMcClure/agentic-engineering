// plugins/protoform/lib/data-home.mjs: where an area keeps what outlives an
// update, and the one-time copy of what it kept as a plugin of its own. Every
// directory here is a throwaway: the person's own data is never read.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FORMER_NAMES, KNOWN_ORIGINS, areaHome, inherit, olderHomes } from "../../../plugins/protoform/lib/data-home.mjs";
import { tempDir, write } from "./helpers.mjs";

const MARKET = "protospatial";
// The plugin's name before 2.0.0, whose data directory is carried over.
const PREVIOUS = "agent" + "craft";
// Its name in 2.x, and the catalog's name until 3.0.0, which an install made then keeps.
const SECOND = "agentic-engineering", OLD_MARKET = "agentic-engineering";
/** A `plugins/data` folder as the host lays one out: this plugin's directory, and where an area's own one was. */
function machine(t, market = MARKET) {
  const data = path.join(tempDir(t, "data-home-"), "plugins", "data");
  const current = path.join(data, `protoform-${market}`);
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

test("the older homes are beside this plugin's directory, under the origins each name was installed from", (t) => {
  const m = machine(t);
  const at = (...dirs) => dirs.map((dir) => path.join(m.data, dir));
  assert.deepEqual(olderHomes("design", m.env), at(
    `protoform-${OLD_MARKET}/design`, "protoform-synced/design",
    `${SECOND}-${MARKET}/design`, `${SECOND}-${OLD_MARKET}/design`, `${SECOND}-synced/design`,
    `${PREVIOUS}-${MARKET}/design`, `${PREVIOUS}-${OLD_MARKET}/design`,
    `design-${MARKET}`, `design-${OLD_MARKET}`,
  ));
  // A trailing separator is the same directory.
  assert.deepEqual(olderHomes("design", { CLAUDE_PLUGIN_DATA: m.current + path.sep }), olderHomes("design", m.env));
  // An origin nobody listed: the plugin's earlier names under that same origin, and nothing under another.
  const fork = machine(t, "a-fork");
  assert.deepEqual(olderHomes("docs", fork.env).filter((dir) => !dir.includes("-a-fork")), []);
  assert.ok(olderHomes("docs", fork.env).includes(path.join(fork.data, "picture-this-a-fork")));
  // A data directory that is not named for this plugin (a test's, a person's override) says nothing about an origin.
  for (const data of [path.join(m.data, "somewhere"), path.join(m.data, "protoform"), path.join(m.data, `write-like-me-${MARKET}`)]) {
    assert.deepEqual(olderHomes("design", { CLAUDE_PLUGIN_DATA: data }), [], data);
    assert.deepEqual(olderHomes("writing", { CLAUDE_PLUGIN_DATA: data }), [path.join(data, "write-like-me")], data);
  }
  for (const env of [{}, { CLAUDE_PLUGIN_DATA: "" }]) assert.deepEqual(olderHomes("writing", env), []);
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
  const source = fs.readFileSync(new URL("../../../plugins/protoform/lib/data-home.mjs", import.meta.url), "utf8");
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
  const source = (rel) => fs.readFileSync(new URL(`../../../plugins/protoform/${rel}`, import.meta.url), "utf8");
  for (const [area, rel] of [["writing", "skills/writing/scripts/wlm/paths.mjs"], ["harness", "skills/harness/scripts/launch-studio.mjs"], ["docs", "skills/docs/scripts/lib/home.mjs"], ["design", "skills/design/scripts/lib/system.mjs"]]) {
    const text = source(rel);
    assert.match(text, /\binherit\(AREA\b/, `${rel} calls inherit`);
    assert.match(text, new RegExp(`const AREA = "${area}"`), `${rel} keeps its data under ${area}`);
  }
});

test("docs copies the figure studio picture-this kept, once, and pt finds it there", async (t) => {
  const m = machine(t);
  write(m.home("picture-this"), "studio/.install-stamp", "abc");
  const { dataHome } = await import("../../../plugins/protoform/skills/docs/scripts/lib/home.mjs");
  assert.equal(dataHome(m.env), m.home("docs"));
  assert.deepEqual(tree(m.home("docs")), { "studio/.install-stamp": "abc" });
  assert.deepEqual(tree(m.home("picture-this")), { "studio/.install-stamp": "abc" }, "a copy: the old folder is left as it was");
});

// The same plugin installed from another origin: the catalog's copy, and the
// one Anthropic's plugin directory installs (`synced`). The host names each
// copy's data directory for its origin, so a person who moves from one to
// the other finds the area's folder under the other name.
test("the origins this plugin is known to install from are the catalog's, by either of its names, and the directory's", () => {
  assert.deepEqual(KNOWN_ORIGINS, [MARKET, OLD_MARKET, "synced"]);
});

// The plugin was agentic-engineering in 2.x and agentcraft in 1.x, both from a
// catalog named agentic-engineering. The host moves an install to the new name
// under the catalog's old one, copies no data, and leaves the old directory.
/** A `plugins/data` folder where this copy is `protoform-<origin>` and each of `kept` ({ "<plugin>-<origin>/<folder>": says }) holds one file. */
function kept(t, origin, dirs) {
  const m = machine(t, origin);
  for (const [dir, says] of Object.entries(dirs)) write(path.join(m.data, dir), "observations.jsonl", says);
  return { ...m, got: (area) => { inherit(area, m.env); return tree(m.home(area))["observations.jsonl"]; } };
}

test("what 2.x kept is copied into the renamed plugin, by the catalog's old name and by its new one", (t) => {
  for (const origin of [OLD_MARKET, MARKET, "synced"]) {
    const m = kept(t, origin, { [`${SECOND}-${OLD_MARKET}/writing`]: "2.x\n" });
    const from = path.join(m.data, `${SECOND}-${OLD_MARKET}`, "writing");
    assert.deepEqual(inherit("writing", m.env), ["observations.jsonl"], origin);
    assert.deepEqual(tree(m.home("writing")), { "observations.jsonl": "2.x\n" }, origin);
    assert.deepEqual(tree(from), { "observations.jsonl": "2.x\n" }, "a copy: the old directory is left as it was");
    write(from, "later.md", "later\n");
    assert.deepEqual(inherit("writing", m.env), [], "once");
  }
  // 2.x came from the plugin directory too, and an early 2.0 kept an area's data under the name the area had then.
  assert.equal(kept(t, MARKET, { [`${SECOND}-synced/writing`]: "2.x, from the directory\n" }).got("writing"), "2.x, from the directory\n");
  assert.equal(kept(t, OLD_MARKET, { [`${SECOND}-${OLD_MARKET}/write-like-me`]: "2.0\n" }).got("writing"), "2.0\n");
  assert.equal(kept(t, OLD_MARKET, { [`${SECOND}-${OLD_MARKET}/design`]: "a profile\n" }).got("design"), "a profile\n");
});

test("a copy from one of the catalog's names finds what the copy from the other kept", (t) => {
  assert.equal(kept(t, MARKET, { [`protoform-${OLD_MARKET}/writing`]: "under the old catalog name\n" }).got("writing"), "under the old catalog name\n");
  assert.equal(kept(t, OLD_MARKET, { [`protoform-${MARKET}/writing`]: "under the new catalog name\n" }).got("writing"), "under the new catalog name\n");
});

test("whichever name the catalog has now, what 1.x and the areas' own plugins kept under its old one is found", (t) => {
  for (const origin of [OLD_MARKET, MARKET]) {
    assert.equal(kept(t, origin, { [`${PREVIOUS}-${OLD_MARKET}/write-like-me`]: "1.x\n" }).got("writing"), "1.x\n", origin);
    assert.equal(kept(t, origin, { [`write-like-me-${OLD_MARKET}`]: "its own plugin\n" }).got("writing"), "its own plugin\n", origin);
  }
});

test("where several earlier copies hold data, the plugin's most recent name wins, and this copy's origin wins within a name", (t) => {
  const newestFirst = [
    `protoform-${OLD_MARKET}/writing`, "protoform-synced/writing",
    `${SECOND}-${MARKET}/writing`, `${SECOND}-${OLD_MARKET}/writing`, `${SECOND}-${OLD_MARKET}/write-like-me`, `${SECOND}-synced/writing`,
    `${PREVIOUS}-${OLD_MARKET}/write-like-me`, `write-like-me-${OLD_MARKET}`,
  ];
  for (let i = 0; i < newestFirst.length; i++) {
    const m = kept(t, MARKET, Object.fromEntries(newestFirst.slice(i).map((dir) => [dir, `${dir}\n`])));
    assert.equal(m.got("writing"), `${newestFirst[i]}\n`);
  }
});

// docs and harness keep npm installs, whose .bin is relative links: one that
// came across pointing into the old directory would break the day it is deleted.
test("a relative link comes across as it was, not pointed back into the old directory", { skip: process.platform === "win32" && "a link needs a privilege Windows does not give by default" }, (t) => {
  const m = kept(t, OLD_MARKET, {});
  const from = path.join(m.data, `${SECOND}-${OLD_MARKET}`, "harness", "app");
  write(from, "node_modules/vite/vite.js", "run\n");
  fs.mkdirSync(path.join(from, "node_modules", ".bin"));
  fs.symlinkSync("../vite/vite.js", path.join(from, "node_modules", ".bin", "vite"));
  assert.deepEqual(inherit("harness", m.env), ["app"]);
  fs.rmSync(path.join(m.data, `${SECOND}-${OLD_MARKET}`), { recursive: true });
  assert.equal(fs.readFileSync(path.join(m.home("harness"), "app", "node_modules", ".bin", "vite"), "utf8"), "run\n");
});

test("an earlier name's directory under an origin that name never had is not ours, and is not read", (t) => {
  // The areas' own plugins and 1.x were in the catalog alone: in the directory, a plugin of that name is somebody else's.
  for (const dir of ["write-like-me-synced", `${PREVIOUS}-synced/write-like-me`, `${SECOND}-a-fork/writing`, `${SECOND}-synced-fork/writing`]) {
    assert.equal(kept(t, MARKET, { [dir]: "someone else's\n" }).got("writing"), undefined, dir);
  }
});

test("data the catalog's copy kept is copied into a directory install's home once, and the reverse", (t) => {
  const m = machine(t, "synced");
  const catalog = path.join(m.data, `protoform-${MARKET}`);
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
  write(path.join(back.data, "protoform-synced", "writing"), "observations.jsonl", "from the directory install\n");
  assert.deepEqual(inherit("writing", back.env), ["observations.jsonl"]);
  assert.deepEqual(tree(back.home("writing")), { "observations.jsonl": "from the directory install\n" });
});

test("the other origin's copy of this plugin wins over an older plugin name's leftovers, and this directory's own old folder wins over both", (t) => {
  const m = machine(t, "synced");
  const catalog = path.join(m.data, `protoform-${MARKET}`);
  write(path.join(catalog, "writing"), "observations.jsonl", "the catalog's copy\n");
  write(path.join(m.data, `${PREVIOUS}-synced`, "write-like-me"), "observations.jsonl", "the plugin's previous name\n");
  write(m.former("write-like-me"), "observations.jsonl", "the area's own plugin\n");
  assert.deepEqual(inherit("writing", m.env), ["observations.jsonl"]);
  assert.deepEqual(tree(m.home("writing")), { "observations.jsonl": "the catalog's copy\n" });

  // The other origin under the area's old name comes after its new one there, and still before an older plugin name.
  const renamed = machine(t, "synced");
  write(path.join(renamed.data, `protoform-${MARKET}`, "write-like-me"), "changelog.md", "# the catalog's, before the rename\n");
  write(renamed.former("write-like-me"), "changelog.md", "# own\n");
  assert.deepEqual(inherit("writing", renamed.env), ["changelog.md"]);
  assert.deepEqual(tree(renamed.home("writing")), { "changelog.md": "# the catalog's, before the rename\n" });
  const both = machine(t, "synced");
  write(path.join(both.data, `protoform-${MARKET}`, "write-like-me"), "changelog.md", "# old name\n");
  write(path.join(both.data, `protoform-${MARKET}`, "writing"), "changelog.md", "# new name\n");
  assert.deepEqual(inherit("writing", both.env), ["changelog.md"]);
  assert.deepEqual(tree(both.home("writing")), { "changelog.md": "# new name\n" });

  const own = machine(t, "synced");
  write(own.home("write-like-me"), "changelog.md", "# this directory, before the rename\n");
  write(path.join(own.data, `protoform-${MARKET}`, "writing"), "changelog.md", "# the catalog's\n");
  assert.deepEqual(inherit("writing", own.env), ["changelog.md"]);
  assert.deepEqual(tree(own.home("writing")), { "changelog.md": "# this directory, before the rename\n" });
});

test("a directory that only looks like another origin's, and any copy under an unknown origin, are never read", (t) => {
  // `protoform-x-y` is not this plugin under a known origin: it belongs to something else.
  const m = machine(t);
  write(path.join(m.data, "protoform-x-y", "design"), "profile.json", "someone else's\n");
  write(path.join(m.data, "protoform-synced-fork", "design"), "profile.json", "someone else's\n");
  assert.deepEqual(inherit("design", m.env), []);
  assert.equal(fs.existsSync(m.current), false);

  // Running under an origin nobody listed, no other origin's copy is read.
  const unknown = machine(t, "a-fork");
  write(path.join(unknown.data, `protoform-${MARKET}`, "design"), "profile.json", "the catalog's\n");
  write(path.join(unknown.data, "protoform-synced", "design"), "profile.json", "the directory's\n");
  for (const plugin of ["protoform", SECOND]) write(path.join(unknown.data, `${plugin}-${OLD_MARKET}`, "design"), "profile.json", "the old catalog name's\n");
  assert.deepEqual(inherit("design", unknown.env), []);
  assert.equal(fs.existsSync(unknown.current), false);
});
