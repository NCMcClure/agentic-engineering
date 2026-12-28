#!/usr/bin/env node
// Install this checkout's plugins into Claude Code for your user, without the
// host CLI.
//
// Claude Code reads plugins off the filesystem, so the installer writes what
// `/plugin install` would have written: a cached copy per plugin version, the
// marketplace registry, the install registry, and the enable flag.
//
// Usage:
//   node scripts/install.mjs [--uninstall] [--plugins a,b] [--dry-run] [--force]
//
// --dry-run prints every write and touches nothing. --uninstall reverses the
// writes. --force is for the two collisions install() refuses: another
// marketplace under this one's name, and a copy of the plugin the person
// installed under the name the catalog had before. The config directory is
// CLAUDE_CONFIG_DIR when set, ~/.claude otherwise.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { OLD_CATALOG_NAME, OLD_NAMES, OLD_PLUGIN_NAMES, readJson, writeJson } from "./lib.mjs";

const REPO = path.resolve(import.meta.dirname, "..");
const CONFIG = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const CATALOG = readJson(path.join(REPO, ".claude-plugin", "marketplace.json"));
const NAME = CATALOG.name;

// ---- arguments ---------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const DRY = flag("--dry-run");
const FORCE = flag("--force");
const UNINSTALL = flag("--uninstall");

// An external entry has no tree here to copy, so only the ./plugins/ entries
// install from a checkout. Each area of a plugin here was a plugin of its own
// once, under the area's name or one of OLD_NAMES, and the catalog lists none
// of them now; the plugin itself went by OLD_PLUGIN_NAMES before. So the
// installer never installs one, and it retires what an earlier run left under
// such a name: that copy is the old plugin whole, and beside the new one every
// hook would run twice. The catalog was renamed as well, so an earlier run may
// have left its copy under OLD_CATALOG_NAME (retireOldCatalog).
const all = CATALOG.plugins.filter((p) => typeof p.source === "string").map((p) => p.name);
const areasOf = (plugin) => {
  const skills = path.join(REPO, "plugins", plugin, "skills");
  return fs.existsSync(skills) ? fs.readdirSync(skills).filter((name) => fs.existsSync(path.join(skills, name, "routes"))) : [];
};
const old = [...new Set([...all.flatMap(areasOf), ...Object.keys(OLD_NAMES), ...OLD_PLUGIN_NAMES])].filter((p) => !all.includes(p));
const wanted = value("--plugins")?.split(",").map((s) => s.trim()).filter(Boolean) ?? all;
const unknown = wanted.filter((p) => !all.includes(p));
if (unknown.length) {
  const moved = unknown.filter((p) => old.includes(p));
  console.error(`not in this checkout: ${unknown.join(", ")}; it ships ${all.join(", ")}${moved.length ? ` (${moved.join(", ")} moved into ${all.join(", ")})` : ""}`);
  process.exitCode = 2;
}

// ---- write primitives --------------------------------------------------
// Every mutation goes through one of these three, so --dry-run is one branch
// each rather than a flag threaded through the rest.
const say = (verb, detail) => console.log(`${DRY ? "would " : ""}${verb} ${detail}`);
const exists = (p) => fs.existsSync(p);

function copyTree(from, to) {
  say("copy", `${path.relative(REPO, from)} -> ${to}`);
  if (DRY) return;
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function removeTree(p) {
  if (!exists(p)) return;
  say("remove", p);
  if (DRY) return;
  fs.rmSync(p, { recursive: true, force: true });
}

/**
 * Read a JSON file the host owns, hand it to `mutate`, write it back only if
 * something changed. Every key the file already carried survives; the only
 * thing that can differ is formatting (two-space, one trailing newline).
 */
function editJson(file, fallback, mutate) {
  let data = fallback;
  if (exists(file)) {
    try { data = readJson(file); }
    catch (e) { throw new Error(`${file} is not valid JSON (${e.message}); fix or move it, the installer will not overwrite it blind`); }
  }
  const before = JSON.stringify(data);
  const summary = mutate(data);
  if (JSON.stringify(data) === before) return false;
  say("write", `${file}: ${summary}`);
  if (!DRY) writeJson(file, data);
  return true;
}

const versionOf = (plugin) => readJson(path.join(REPO, "plugins", plugin, ".claude-plugin", "plugin.json")).version;
const plugins = path.join(CONFIG, "plugins");
const FILES = {
  known: path.join(plugins, "known_marketplaces.json"),
  installed: path.join(plugins, "installed_plugins.json"),
  settings: path.join(CONFIG, "settings.json"),
};
/** Where the marketplace an install displaced is parked, so --uninstall can put it back instead of deleting it. */
const displacedOf = (market) => path.join(plugins, `.${market}-displaced.json`);
const cacheOf = (plugin, market = NAME) => path.join(plugins, "cache", market, plugin);
const readOr = (file, fallback) => (exists(file) ? readJson(file) : fallback);
/** The user-scope install only: a project's own install of the same plugin is not ours to touch. */
const others = (data, key) => (data.plugins?.[key] ?? []).filter((e) => e.scope !== "user");

/**
 * Drop the user-scope install of each plugin in `list` from a marketplace: its
 * cached copy, its install record, its enable flag. A version another scope's
 * install still points at stays on disk, and so does every data directory: an
 * area that inherits state copies it from there. `why` ends the line that says
 * so. Gives the ids still installed from that marketplace.
 */
function drop(list, market, why = "") {
  const ids = list.map((plugin) => `${plugin}@${market}`);
  const installed = readOr(FILES.installed, {});
  for (const plugin of list) {
    const kept = new Set(others(installed, `${plugin}@${market}`).map((e) => e.installPath));
    const root = cacheOf(plugin, market);
    for (const version of exists(root) ? fs.readdirSync(root) : []) if (!kept.has(path.join(root, version))) removeTree(path.join(root, version));
    if (!DRY && exists(root) && !fs.readdirSync(root).length) fs.rmdirSync(root);
  }
  let remaining = [];
  editJson(FILES.installed, { version: 2, plugins: {} }, (data) => {
    for (const id of ids) {
      const rest = others(data, id);
      if (rest.length) data.plugins[id] = rest;
      else delete (data.plugins ?? {})[id];
    }
    remaining = Object.keys(data.plugins ?? {}).filter((k) => k.endsWith(`@${market}`));
    return `dropped the user-scope install of ${ids.join(", ")}${why}`;
  });
  editJson(FILES.settings, {}, (data) => {
    for (const id of ids) delete (data.enabledPlugins ?? {})[id];
    return `dropped enabledPlugins for ${ids.join(", ")}`;
  });
  return remaining;
}

const EARLIER = `, an earlier copy of ${all.join(", ")}`;
/**
 * Drop what an earlier run of this installer, or the host, left under each old
 * name. Only for a name that has a directory under this marketplace's cache; a
 * name with none is not touched, so an enable flag set by hand stays.
 */
function retire(list) {
  const left = list.filter((plugin) => exists(cacheOf(plugin)));
  if (left.length) drop(left, NAME, EARLIER);
}

/**
 * Take a marketplace this installer registered off again, unless something is
 * still installed from it, or put back the one it displaced. A parked entry
 * goes back as soon as our plugins are gone: whatever else is installed under
 * the name belongs to that entry, not to a checkout, so leaving ours in place
 * is what would strand it.
 */
function dropMarketplace(market, remaining, ours) {
  const file = displacedOf(market), parked = readOr(file, null);
  if (!parked && remaining.length) {
    console.log(`kept the "${market}" marketplace entry, ${remaining.length} plugin(s) still installed from it.`);
    return;
  }
  editJson(FILES.known, {}, (data) => {
    if (parked) { data[market] = parked; return `["${market}"] restored to the entry this install displaced`; }
    if (!ours(data[market])) return "";
    delete data[market];
    return `["${market}"] removed`;
  });
  if (parked) removeTree(file);
}

// Until 3.0.0 this catalog was OLD_CATALOG_NAME, so what an earlier run of this
// installer put there, from this checkout or another, is under that name, and
// the host may have given the plugin its new one there since. An entry from a
// forge is the marketplace the person added themselves.
const UNDER_OLD_NAME = [...old, ...all];
const fromCheckout = (entry) => entry?.source?.source === "directory";
/** The plugin's names that have a user-scope install under the catalog's old name. */
const recorded = () => {
  const records = readOr(FILES.installed, {}).plugins ?? {};
  return UNDER_OLD_NAME.filter((plugin) => (records[`${plugin}@${OLD_CATALOG_NAME}`] ?? []).some((e) => e.scope === "user"));
};

/**
 * Take the plugin off the catalog's old name, and that marketplace with it
 * where a checkout put it there. By its record as well as its folder: a plugin
 * the host renamed has no folder, since one from a checkout loads in place.
 */
function retireOldCatalog() {
  const named = recorded();
  const left = UNDER_OLD_NAME.filter((plugin) => named.includes(plugin) || exists(cacheOf(plugin, OLD_CATALOG_NAME)));
  if (left.length) dropMarketplace(OLD_CATALOG_NAME, drop(left, OLD_CATALOG_NAME, EARLIER), fromCheckout);
}

/** The id of a copy the person installed for themselves under the catalog's old name, or undefined. */
function ownCopy(known) {
  const entry = known[OLD_CATALOG_NAME], [plugin] = recorded();
  return entry && !fromCheckout(entry) && plugin ? `${plugin}@${OLD_CATALOG_NAME}` : undefined;
}

function install(list) {
  const now = new Date().toISOString();
  const known = readOr(FILES.known, {});
  const prior = known[NAME];
  const collision = prior && prior.installLocation !== REPO;
  if (collision && !FORCE) {
    console.error([
      `A different marketplace is already registered as "${NAME}":`,
      `  ${JSON.stringify(prior.source)}`,
      "Claude Code allows one source per marketplace name, so installing this checkout would repoint it.",
      "Re-run with --force to do that (the displaced entry is saved, and --uninstall restores it).",
    ].join("\n"));
    process.exitCode = 1;
    return;
  }
  const own = ownCopy(known);
  if (own && !FORCE) {
    console.error([
      `${own} is installed already, from`,
      `  ${JSON.stringify(known[OLD_CATALOG_NAME].source)}`,
      `"${OLD_CATALOG_NAME}" is the name this catalog had until 3.0.0. Beside that copy this checkout's would not load, or every hook would run twice.`,
      "Re-run with --force to take that one off first. Its data and its marketplace stay, so /plugin install puts it back.",
    ].join("\n"));
    process.exitCode = 1;
    return;
  }
  retireOldCatalog();
  if (collision && !exists(displacedOf(NAME))) {
    say("write", `${displacedOf(NAME)}: park the marketplace entry this install displaces`);
    if (!DRY) writeJson(displacedOf(NAME), prior);
  }

  for (const plugin of list) {
    const version = versionOf(plugin);
    const key = `${plugin}@${NAME}`;
    const dir = path.join(cacheOf(plugin), version);
    copyTree(path.join(REPO, "plugins", plugin), dir);

    editJson(FILES.installed, { version: 2, plugins: {} }, (data) => {
      data.version ??= 2;
      data.plugins ??= {};
      const was = (data.plugins[key] ?? []).find((e) => e.scope === "user");
      data.plugins[key] = [...others(data, key), { scope: "user", installPath: dir, version, installedAt: was?.installedAt ?? now, lastUpdated: now }];
      return `plugins["${key}"] = user scope at ${version}`;
    });
    editJson(FILES.settings, {}, (data) => {
      data.enabledPlugins ??= {};
      data.enabledPlugins[key] = true;
      return `enabledPlugins["${key}"] = true`;
    });
  }

  editJson(FILES.known, {}, (data) => {
    data[NAME] = { source: { source: "directory", path: REPO }, installLocation: REPO, lastUpdated: now };
    return `["${NAME}"] = directory source at ${REPO}`;
  });
  console.log(DRY ? `${list.length} plugin(s) would be installed.` : `${list.length} plugin(s) installed. Start a new session to load them.`);
}

function uninstall(list) {
  // What 2.x installed from a checkout goes too. A copy the person installed is not this installer's to take off.
  if (!ownCopy(readOr(FILES.known, {}))) retireOldCatalog();
  dropMarketplace(NAME, drop(list, NAME), (entry) => entry?.installLocation === REPO);
  console.log(DRY ? "nothing was uninstalled (dry run)." : "uninstalled.");
}

// ---- drive -------------------------------------------------------------
if (!process.exitCode) {
  console.log(`${UNINSTALL ? "uninstalling" : "installing"} ${wanted.join(", ")}${DRY ? " (dry run)" : ""}`);
  try {
    // Before either direction: an earlier copy under an old name.
    retire(old);
    if (UNINSTALL) uninstall(wanted);
    else install(wanted);
  } catch (e) {
    console.error(`install failed: ${e.message}`);
    process.exitCode = 1;
  }
}
