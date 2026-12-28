// install.mjs against a throwaway config directory: what it writes, what it
// leaves alone, that --uninstall puts back what it found, and what it does
// with the name an area had as a plugin of its own: never installs one, and
// retires the copy an earlier run left under it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { AREA_PLUGIN, OLD_CATALOG_NAME, OLD_NAMES } from "../../lib.mjs";
import { REPO, runNode } from "./helpers.mjs";

const MARKET = "protospatial";
const KEY = `${AREA_PLUGIN}@${MARKET}`;
const VERSION = JSON.parse(fs.readFileSync(path.join(REPO, "plugins", AREA_PLUGIN, ".claude-plugin", "plugin.json"), "utf8")).version;
// The old name of a plugin that is an area now.
const OLD = "agent-works";
const OLD_KEY = `${OLD}@${MARKET}`;

function config(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-config-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`);
  };
  for (const [rel, value] of Object.entries(files)) put(rel, value);
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), "utf8"));
  const run = (...args) => runNode("scripts/install.mjs", args, { env: { ...process.env, CLAUDE_CONFIG_DIR: dir } });
  return { dir, read, run, put, cache: (...rel) => path.join(dir, "plugins", "cache", MARKET, ...rel) };
}

/** A config directory as an earlier install of the old plugin left it: a cached version, a user-scope record, the enable flag, and its data. */
function earlier(t) {
  const c = config(t);
  const cached = c.cache(OLD, "1.4.0");
  c.put(path.relative(c.dir, path.join(cached, ".claude-plugin", "plugin.json")), { name: OLD, version: "1.4.0" });
  c.put("plugins/installed_plugins.json", { version: 2, plugins: { [OLD_KEY]: [{ scope: "user", installPath: cached, version: "1.4.0" }], "other@elsewhere": [{ scope: "user", installPath: "x", version: "1.0.0" }] } });
  c.put("settings.json", { theme: "dark", enabledPlugins: { [OLD_KEY]: true, "other@elsewhere": true } });
  c.put(`plugins/data/${OLD}-${MARKET}/board.json`, { kept: true });
  return { ...c, cached };
}

test("a bare install writes protoform alone: the cached copy, both registries, and the enable flag", (t) => {
  const { read, run, cache } = config(t, { "settings.json": { theme: "dark", enabledPlugins: { "other@elsewhere": true } } });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^1 plugin\(s\) installed\./m);
  const cached = cache(AREA_PLUGIN, VERSION);
  assert.ok(fs.existsSync(path.join(cached, ".claude-plugin", "plugin.json")));
  assert.ok(fs.existsSync(path.join(cached, "skills", "protoform", "SKILL.md")));
  assert.deepEqual(fs.readdirSync(cache()), [AREA_PLUGIN], "the one plugin and nothing else");
  const installed = read("plugins/installed_plugins.json").plugins;
  assert.deepEqual(Object.keys(installed), [KEY]);
  const [entry] = installed[KEY];
  assert.deepEqual({ scope: entry.scope, installPath: entry.installPath, version: entry.version }, { scope: "user", installPath: cached, version: VERSION });
  assert.deepEqual(read("settings.json"), { theme: "dark", enabledPlugins: { "other@elsewhere": true, [KEY]: true } });
  assert.equal(read("plugins/known_marketplaces.json")[MARKET].source.path, REPO);
});

test("--dry-run writes nothing", (t) => {
  const { dir, run } = config(t);
  const result = run("--dry-run");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^would copy /m);
  assert.match(result.stdout, /^1 plugin\(s\) would be installed\.$/m);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("a project's own install of the same plugin survives install and uninstall", (t) => {
  const project = { scope: "project", projectPath: "somewhere", installPath: "elsewhere", version: "0.0.1" };
  const { read, run } = config(t, { "plugins/installed_plugins.json": { version: 2, plugins: { [KEY]: [project] } } });
  assert.equal(run().status, 0);
  assert.deepEqual(read("plugins/installed_plugins.json").plugins[KEY].map((e) => e.scope), ["project", "user"]);
  assert.equal(run("--uninstall").status, 0);
  assert.deepEqual(read("plugins/installed_plugins.json").plugins[KEY], [project]);
});

test("a marketplace of the same name from another source is refused, then parked by --force and restored by --uninstall", (t) => {
  const theirs = { source: { source: "github", repo: "someone/protospatial" }, installLocation: "their-clone", lastUpdated: "2026-01-01T00:00:00.000Z" };
  const { dir, read, run, cache } = config(t, { "plugins/known_marketplaces.json": { [MARKET]: theirs, other: { source: { source: "github", repo: "a/b" } } } });

  const refused = run();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /A different marketplace is already registered as "protospatial"/);
  assert.deepEqual(read("plugins/known_marketplaces.json")[MARKET], theirs);
  assert.ok(!fs.existsSync(path.join(dir, "plugins", "cache")));

  assert.equal(run("--force").status, 0);
  assert.equal(read("plugins/known_marketplaces.json")[MARKET].source.source, "directory");

  assert.equal(run("--uninstall").status, 0);
  const known = read("plugins/known_marketplaces.json");
  assert.deepEqual(known[MARKET], theirs);
  assert.ok(known.other);
  assert.equal(read("plugins/installed_plugins.json").plugins[KEY], undefined);
  assert.equal(read("settings.json").enabledPlugins[KEY], undefined);
  assert.ok(!fs.existsSync(cache(AREA_PLUGIN)));
});

test("a plugin the checkout does not ship is refused before anything is written", (t) => {
  const { dir, run } = config(t);
  const result = run("--plugins", "no-such-plugin");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^not in this checkout: no-such-plugin; it ships protoform$/m);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("an old name is never installed: asked for by name it is refused, with where it moved", (t) => {
  const { dir, run } = config(t);
  const result = run("--plugins", OLD);
  assert.equal(result.status, 2);
  assert.equal(result.stderr.trim(), `not in this checkout: ${OLD}; it ships ${AREA_PLUGIN} (${OLD} moved into ${AREA_PLUGIN})`);
  assert.deepEqual(fs.readdirSync(dir), [], "nothing is written");
  const both = run("--plugins", `${AREA_PLUGIN},${OLD}`);
  assert.equal(both.status, 2, "one old name in the list refuses the whole run");
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("the catalog lists the one plugin, and a name a plugin had before it was renamed is retired too", (t) => {
  const catalog = JSON.parse(fs.readFileSync(path.join(REPO, ".claude-plugin", "marketplace.json"), "utf8"));
  assert.deepEqual(catalog.plugins.filter((p) => typeof p.source === "string").map((p) => p.name), [AREA_PLUGIN]);
  const [renamed] = Object.keys(OLD_NAMES);
  const { run, cache } = config(t);
  fs.mkdirSync(cache(renamed, "0.1.0"), { recursive: true });
  assert.equal(run().status, 0);
  assert.deepEqual(fs.readdirSync(cache()), [AREA_PLUGIN]);
});

test("an install retires the copy an earlier run left under an old name, and leaves its data alone", (t) => {
  const { dir, read, run, cache, cached } = earlier(t);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`remove ${cached}`), result.stdout);
  assert.ok(!fs.existsSync(cache(OLD)), "the old plugin's cached versions are gone, and its empty folder with them");
  const installed = read("plugins/installed_plugins.json").plugins;
  assert.deepEqual(Object.keys(installed).sort(), [KEY, "other@elsewhere"].sort(), "its user-scope record is dropped, another plugin's stays");
  assert.deepEqual(read("settings.json"), { theme: "dark", enabledPlugins: { "other@elsewhere": true, [KEY]: true } });
  assert.deepEqual(read(`plugins/data/${OLD}-${MARKET}/board.json`), { kept: true }, "the old plugin's data folder is where an area copies its state from");
  assert.ok(fs.existsSync(path.join(dir, "plugins", "cache", MARKET, AREA_PLUGIN, VERSION)));
});

test("a version of an old plugin that another scope still points at stays on disk, with that scope's record", (t) => {
  const { read, run, put, cache } = earlier(t);
  const kept = cache(OLD, "1.3.0");
  fs.mkdirSync(kept, { recursive: true });
  const project = { scope: "project", projectPath: "somewhere", installPath: kept, version: "1.3.0" };
  const records = read("plugins/installed_plugins.json");
  records.plugins[OLD_KEY].unshift(project);
  put("plugins/installed_plugins.json", records);
  assert.equal(run().status, 0);
  assert.deepEqual(fs.readdirSync(cache(OLD)), ["1.3.0"], "only the version nothing points at is removed");
  assert.deepEqual(read("plugins/installed_plugins.json").plugins[OLD_KEY], [project]);
});

test("an old name with no folder under this marketplace's cache is left alone, enable flag and all", (t) => {
  const { read, run } = config(t, {
    "settings.json": { enabledPlugins: { [OLD_KEY]: true } },
    "plugins/installed_plugins.json": { version: 2, plugins: { [OLD_KEY]: [{ scope: "user", installPath: "from-the-host", version: "2.0.0" }] } },
  });
  assert.equal(run().status, 0);
  assert.equal(read("settings.json").enabledPlugins[OLD_KEY], true, "a flag set by hand, or by the host, stays");
  assert.equal(read("plugins/installed_plugins.json").plugins[OLD_KEY].length, 1);
});

test("--dry-run says what it would retire and writes none of it, and --uninstall retires too", (t) => {
  const { read, run, cache, cached } = earlier(t);
  const dry = run("--dry-run");
  assert.equal(dry.status, 0, dry.stderr);
  assert.ok(dry.stdout.includes(`would remove ${cached}`), dry.stdout);
  assert.match(dry.stdout, new RegExp(`^would write .*installed_plugins\\.json: dropped the user-scope install of ${OLD_KEY}, an earlier copy of protoform$`, "m"));
  assert.match(dry.stdout, new RegExp(`^would write .*settings\\.json: dropped enabledPlugins for ${OLD_KEY}$`, "m"));
  assert.ok(fs.existsSync(cached), "nothing was removed");
  assert.equal(read("settings.json").enabledPlugins[OLD_KEY], true);
  assert.ok(!fs.existsSync(cache(AREA_PLUGIN)));

  const off = run("--uninstall");
  assert.equal(off.status, 0, off.stderr);
  assert.ok(!fs.existsSync(cache(OLD)));
  assert.equal(read("plugins/installed_plugins.json").plugins[OLD_KEY], undefined);
  assert.equal(read("settings.json").enabledPlugins[OLD_KEY], undefined);
});

// ---- the catalog's old name ------------------------------------------------
// The plugin and the catalog were both agentic-engineering until 3.0.0. An
// install made then is under a marketplace of that name, where the host may
// have given the plugin its new one since. Left beside a new install, every
// hook it has runs as well.
const WAS = OLD_CATALOG_NAME;
const GITHUB = { source: { source: "github", repo: "someone/a-repo" }, installLocation: "their-clone", lastUpdated: "2026-01-01T00:00:00.000Z" };
const CHECKOUT = { source: { source: "directory", path: "a-checkout" }, installLocation: "a-checkout", lastUpdated: "2026-01-01T00:00:00.000Z" };

/** A config directory where `plugin`, 2.x's by default, is installed for the user from a marketplace under the catalog's old name. */
function from2x(t, { plugin = WAS, marketplace = CHECKOUT, folders = [plugin] } = {}) {
  const c = config(t), id = `${plugin}@${WAS}`;
  const cached = (name) => path.join(c.dir, "plugins", "cache", WAS, name, "2.6.0");
  for (const name of folders) c.put(path.relative(c.dir, path.join(cached(name), ".claude-plugin", "plugin.json")), { name, version: "2.6.0" });
  c.put("plugins/installed_plugins.json", { version: 2, plugins: { [id]: [{ scope: "user", installPath: cached(plugin), version: "2.6.0" }] } });
  c.put("plugins/known_marketplaces.json", { [WAS]: marketplace });
  c.put("settings.json", { enabledPlugins: { [id]: true } });
  c.put(`plugins/data/${plugin}-${WAS}/writing/observations.jsonl`, "{}\n");
  return { ...c, id, kept: `plugins/data/${plugin}-${WAS}/writing/observations.jsonl` };
}

test("an install retires what 2.x installed from a checkout, whichever name the host has it under, with its marketplace", (t) => {
  // As the installer left it; once a session has renamed it, which records a folder a local marketplace never fills; and with that folder.
  for (const options of [{}, { plugin: AREA_PLUGIN, folders: [WAS] }, { plugin: AREA_PLUGIN, folders: [WAS, AREA_PLUGIN] }]) {
    const c = from2x(t, options);
    const result = c.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(Object.keys(c.read("plugins/installed_plugins.json").plugins), [KEY], c.id);
    assert.deepEqual(c.read("settings.json").enabledPlugins, { [KEY]: true }, "one copy is enabled, so no hook runs twice");
    assert.deepEqual(Object.keys(c.read("plugins/known_marketplaces.json")), [MARKET]);
    assert.equal(fs.existsSync(path.join(c.dir, "plugins", "cache", WAS, WAS)), false);
    assert.ok(fs.existsSync(path.join(c.dir, c.kept)), "its data is what the new one copies from");
  }
});

test("taking 2.x's marketplace off puts back the one it had displaced", (t) => {
  const c = from2x(t);
  c.put(`plugins/.${WAS}-displaced.json`, GITHUB);
  assert.equal(c.run().status, 0);
  assert.deepEqual(c.read("plugins/known_marketplaces.json")[WAS], GITHUB);
  assert.equal(fs.existsSync(path.join(c.dir, "plugins", `.${WAS}-displaced.json`)), false);
});

test("a copy the person installed under the old name from a forge is theirs: refused, and taken off only with --force", (t) => {
  for (const plugin of [WAS, AREA_PLUGIN]) {
    const c = from2x(t, { plugin, marketplace: GITHUB });
    const before = c.read("plugins/installed_plugins.json");
    const refused = c.run();
    assert.equal(refused.status, 1);
    assert.ok(refused.stderr.startsWith(`${c.id} is installed already, from\n  ${JSON.stringify(GITHUB.source)}\n`), refused.stderr);
    assert.match(refused.stderr, /--force/);
    assert.deepEqual(c.read("plugins/installed_plugins.json"), before);
    assert.equal(c.run("--uninstall").status, 0);
    assert.deepEqual(c.read("plugins/installed_plugins.json"), before, "an uninstall of the checkout's copy never takes it");
    assert.deepEqual(c.read("settings.json").enabledPlugins, { [c.id]: true });

    assert.equal(c.run("--force").status, 0);
    assert.deepEqual(Object.keys(c.read("plugins/installed_plugins.json").plugins), [KEY]);
    assert.deepEqual(c.read("settings.json").enabledPlugins, { [KEY]: true });
    assert.deepEqual(c.read("plugins/known_marketplaces.json")[WAS], GITHUB, "the marketplace stays, to install from again");
  }
});

test("a marketplace that has the old name and nothing of this plugin installed is not looked at twice", (t) => {
  const c = config(t, { "plugins/known_marketplaces.json": { [WAS]: GITHUB } });
  assert.equal(c.run().status, 0);
  assert.deepEqual(c.read("plugins/known_marketplaces.json")[WAS], GITHUB);
});
