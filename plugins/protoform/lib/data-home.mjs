// Where an area keeps what has to outlive a plugin update.
//
// The host gives a plugin one data directory, CLAUDE_PLUGIN_DATA, which it
// names `<config>/plugins/data/<plugin>-<marketplace>` and deletes when the
// plugin is uninstalled. Every area of this plugin shares it, so each takes a
// folder of its own in it, named after the area:
//
//   ${CLAUDE_PLUGIN_DATA}/<area>/
//
// An area that was a plugin of its own once had a data directory of its own,
// beside this one: `<config>/plugins/data/<area>-<marketplace>`. That
// directory lasts only as long as the old plugin stays installed, so what it
// holds is copied across the first time the area finds its own folder empty.
// So is what the plugin kept before 2.0.0, when it was named agentcraft: its
// data directory, `<config>/plugins/data/agentcraft-<marketplace>`, holds the
// same `<area>/` folders.
//
// An area renamed when the areas were regrouped (FORMER_NAMES) kept its data
// under the name it had: in this plugin's directory, `<old-area>/`; under the
// previous plugin name, `agentcraft-<marketplace>/<old-area>/`; and as a
// plugin of its own, `<old-area>-<marketplace>`. Its new folder is filled
// from the first of those that holds something, in that order.
//
// The same plugin installs from more than one origin: this repo's catalog,
// and Anthropic's plugin directory. The host names each copy's data directory
// for its origin, so a person who moves from one to the other has the area's
// folder under the other name, `<plugin>-<other origin>/<area>/`, and it is
// copied in the same way. Only the origins in KNOWN_ORIGINS are looked for,
// and only from a copy whose own origin is one of them.
//
// Import-safe: loading this module reads nothing.
import fs from "node:fs";
import path from "node:path";
import { MARKETPLACE, PLUGIN, installOrigin } from "../hooks/critical-context.mjs";

/** What this plugin was called before 2.0.0, as the host spelled it in a data directory's name. */
const PREVIOUS_PLUGIN = "agentcraft";

/**
 * Where this plugin installs from: the catalog, and the plugin directory,
 * whose origin the host is documented to name `synced` (not yet measured:
 * docs/known-limits/directory-install.mdx). The one place that name is written.
 */
export const KNOWN_ORIGINS = [MARKETPLACE, "synced"];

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

/** The folder an area had in this plugin's data directory under an old name, or null where the host set no data directory. */
export function renamedHome(old, env = process.env) {
  const data = env.CLAUDE_PLUGIN_DATA;
  if (!data || !String(data).trim()) return null;
  return path.join(path.resolve(data), old);
}

/** The data directory the area had as a plugin of its own, or null where this plugin's own directory does not say which marketplace it is from. */
export function formerHome(area, env = process.env) {
  const data = env.CLAUDE_PLUGIN_DATA;
  if (!data || !String(data).trim()) return null;
  const dir = path.resolve(data);
  const name = path.basename(dir);
  if (!name.startsWith(`${PLUGIN}-`)) return null;
  return path.join(path.dirname(dir), `${area}-${name.slice(PLUGIN.length + 1)}`);
}

/** The data directory this plugin had under its previous name, which holds the area's folder, or null where the plugin's own directory does not say which marketplace it is from. */
export function previousHome(area, env = process.env) {
  const data = env.CLAUDE_PLUGIN_DATA;
  if (!data || !String(data).trim()) return null;
  const dir = path.resolve(data);
  const name = path.basename(dir);
  if (!name.startsWith(`${PLUGIN}-`)) return null;
  return path.join(path.dirname(dir), `${PREVIOUS_PLUGIN}-${name.slice(PLUGIN.length + 1)}`, area);
}

/**
 * The folders this area may have in this plugin's data directory under the
 * other known origins, under each name in `names`. None when this copy's own
 * origin is not a known one: a directory it cannot name exactly is not read.
 */
export function otherOriginHomes(names, env = process.env) {
  const origin = installOrigin(env);
  if (!KNOWN_ORIGINS.includes(origin)) return [];
  const root = path.dirname(path.resolve(env.CLAUDE_PLUGIN_DATA));
  return KNOWN_ORIGINS.filter((o) => o !== origin).flatMap((o) => names.map((n) => path.join(root, `${PLUGIN}-${o}`, n)));
}

const entries = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

/**
 * Bring across what the area kept before: in this plugin's directory under
 * a name it had before it was renamed, in this plugin's directory under
 * another known origin, under the plugin's previous name, or as a plugin of
 * its own (the first of those that holds something, in that order). This
 * directory comes first, so a user on one origin finds what they had found
 * before. The other origin's copy comes next, its area's name before an old
 * name, since it is this same plugin and the freshest thing left; an older
 * plugin's leftovers only after it. `was` is
 * the names it had before, FORMER_NAMES's by default; with none, the old
 * directories are looked for under the area's own name. A
 * copy, made once. It runs only while the area's folder is empty or not there
 * and an old directory holds something. Nothing is moved and nothing is overwritten, so
 * the old directory is left as it was and a second run copies nothing. Gives
 * the names it copied, none when there was nothing to do.
 */
export function inherit(area, env = process.env, was = FORMER_NAMES[area] ?? []) {
  const under = was.length ? was : [area];
  const sources = [...was.map((old) => renamedHome(old, env)), ...otherOriginHomes([area, ...was], env), ...under.map((n) => previousHome(n, env)), ...under.map((n) => formerHome(n, env))].filter(Boolean);
  if (!sources.length) return [];
  const home = areaHome(area, env);
  if (entries(home).length) return [];
  const from = sources.find((dir) => entries(dir).length);
  if (!from) return [];
  const names = entries(from).sort();
  fs.mkdirSync(home, { recursive: true });
  for (const name of names) fs.cpSync(path.join(from, name), path.join(home, name), { recursive: true, force: false, errorOnExist: true });
  return names;
}
