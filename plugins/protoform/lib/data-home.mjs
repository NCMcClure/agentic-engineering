// Where an area keeps what has to outlive a plugin update.
//
// The host gives a plugin one data directory, CLAUDE_PLUGIN_DATA, which it
// names `<config>/plugins/data/<plugin>-<marketplace>` and deletes when the
// plugin is uninstalled. Every area of this plugin shares it, so each takes a
// folder of its own in it, named after the area:
//
//   ${CLAUDE_PLUGIN_DATA}/<area>/
//
// An area finds its folder empty the first time it runs under a new name, and
// what it kept is copied in then, once (inherit). Three things have been
// renamed, and the host carries no data across any of them:
//
//   the plugin    protoform now; agentic-engineering in 2.x, agentcraft in
//                 1.x (OLD_PLUGINS), and before that each area a plugin of its
//                 own, whose directory held no area folder
//   the catalog   protospatial now, agentic-engineering until 3.0.0. An
//                 install made before then keeps the old one for good, so
//                 `protoform-agentic-engineering` is as current as
//                 `protoform-protospatial`
//   the area      three were renamed when the areas were regrouped, during 2.x
//                 (FORMER_NAMES)
//
// The same plugin installs from Anthropic's plugin directory as well, and a
// person may move from one origin to another, so each name is looked for under
// every origin it was installed from. Only those, and only from a copy whose
// own origin is one of KNOWN_ORIGINS: any other copy looks under its own
// origin alone.
//
// Import-safe: loading this module reads nothing.
import fs from "node:fs";
import path from "node:path";
import { MARKETPLACE, OLD_PLUGINS, PLUGIN, installOrigin } from "../hooks/critical-context.mjs";

/** The catalog's name until 3.0.0. An install made then keeps it, in its id and in its data directory's name. */
const OLD_MARKETPLACE = "agentic-engineering";
/** The plugin directory's, as the host is documented to name it (not yet measured: docs/known-limits/directory-install.mdx). */
const DIRECTORY = "synced";

/** The names the one catalog goes by on people's machines, today's first. */
export const CATALOG_NAMES = [MARKETPLACE, OLD_MARKETPLACE];
/** Where this plugin installs from: the catalog, by either name, and the plugin directory. The one place an origin is written. */
export const KNOWN_ORIGINS = [...CATALOG_NAMES, DIRECTORY];

/**
 * The names an area's data was kept under before it took the one it has:
 * the area, or the areas, it was made from. Only an area with a data folder
 * is here; one that merged several keeps the folder of the one that had data.
 */
export const FORMER_NAMES = { writing: ["write-like-me"], harness: ["workflow-studio"], docs: ["picture-this"] };

/** The area's folder in the plugin's data directory. Throws when the host set no data directory. */
export function areaHome(area, env = process.env) {
  const data = env.CLAUDE_PLUGIN_DATA;
  if (!data || !String(data).trim()) throw new Error(`${area}: CLAUDE_PLUGIN_DATA is not set, so there is nowhere to keep its data`);
  return path.join(path.resolve(data), area);
}

/**
 * Every folder an earlier copy may have kept this area's data in, the newest
 * first: this plugin's own directories, then 2.x's, then 1.x's, then the
 * area's as a plugin of its own. Within a name this copy's own origin comes
 * first, then the others that name was installed from. `was` is the names the
 * area had before. 1.x and the areas' own plugins came before the regroup, so
 * a folder of theirs under a renamed area's new name is not this area's.
 * Where the data directory's name does not say its origin, only the area's old
 * folders in that directory are known.
 */
export function olderHomes(area, env = process.env, was = FORMER_NAMES[area] ?? []) {
  const data = env.CLAUDE_PLUGIN_DATA;
  if (!data || !String(data).trim()) return [];
  const dir = path.resolve(data), root = path.dirname(dir), origin = installOrigin(env);
  if (origin === null) return was.map((old) => path.join(dir, old));
  const from = (...origins) => [...new Set([origin, ...(KNOWN_ORIGINS.includes(origin) ? origins : [])])];
  const under = (plugin, origins, folders) => origins.flatMap((o) => folders.map((f) => path.join(root, `${plugin}-${o}`, f)));
  const names = [area, ...was], first = was.length ? was : [area];
  const [second, oldest] = OLD_PLUGINS;
  return [
    ...under(PLUGIN, from(...KNOWN_ORIGINS), names),
    ...under(second, from(OLD_MARKETPLACE, DIRECTORY), names),
    ...under(oldest, from(OLD_MARKETPLACE), first),
    ...first.flatMap((name) => under(name, from(OLD_MARKETPLACE), [""])),
  ].filter((home) => home !== path.join(dir, area));
}

const entries = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

/**
 * Bring across what the area kept before, from the first of olderHomes that
 * holds something. A copy, made once: it runs only while the area's folder is
 * empty or not there. Nothing is moved and nothing is overwritten, so the old
 * directory is left as it was and a second run copies nothing. Gives the names
 * it copied, none when there was nothing to do.
 */
export function inherit(area, env = process.env, was = FORMER_NAMES[area] ?? []) {
  const from = olderHomes(area, env, was).find((dir) => entries(dir).length);
  if (!from) return [];
  const home = areaHome(area, env);
  if (entries(home).length) return [];
  const names = entries(from).sort();
  fs.mkdirSync(home, { recursive: true });
  for (const name of names) fs.cpSync(path.join(from, name), path.join(home, name), { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });
  return names;
}
