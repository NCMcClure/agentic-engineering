// The .pptx builder's install home. It ships as source under the plugin's
// pptx/ (package.json, package-lock.json, write.mjs); on the person's yes it
// is copied into the docs data folder, <data>/docs/pptx, and its one library
// is installed there with `npm ci --ignore-scripts`. A stamp of the lock's
// hash is written only when that succeeds. The studio's install (studio.mjs,
// installState) is a separate thing and is not touched here.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { childEnv, lockHash, runNpm } from "./studio.mjs";

/** What the builder needs to run; all of it is copied. */
export const PPTX_FILES = Object.freeze(["package.json", "package-lock.json", "write.mjs"]);
export const PPTX_DIR = "pptx";
const STAMP = ".install-stamp";
export const NPM_ARGS = Object.freeze(["ci", "--no-audit", "--no-fund", "--ignore-scripts"]);

const read = (file) => { try { return fs.readFileSync(file, "utf8").trim(); } catch { return ""; } };

/** The folders of the builder's install, under the docs data folder. */
export function pptxLayout(home) {
  const dir = path.join(home, PPTX_DIR);
  return { dir, write: path.join(dir, "write.mjs"), stamp: path.join(dir, STAMP), library: path.join(dir, "node_modules", "pptxgenjs") };
}

/** The plugin's own copy: where the sources and the lockfile are. */
export const pptxSource = (pluginRoot) => path.join(pluginRoot, PPTX_DIR);

/** "ready" when the installed packages match the plugin's lockfile, "stale" when another lockfile was installed, "missing" when none was. */
export function pptxState(home, pluginRoot) {
  const stamp = read(pptxLayout(home).stamp);
  if (!stamp) return "missing";
  return stamp === lockHash(path.join(pptxSource(pluginRoot), "package-lock.json")) ? "ready" : "stale";
}

/**
 * What the install would download, measured from the lockfile: the number of
 * packages, the hosts they come from, and the library's pinned version. The
 * size on disk is the figure package.json records from a real install of the
 * same lockfile (a lockfile holds no sizes); a unit test holds its package
 * count to the lockfile's.
 */
export function pptxDownload(pluginRoot) {
  const src = pptxSource(pluginRoot);
  const lock = JSON.parse(fs.readFileSync(path.join(src, "package-lock.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8"));
  const entries = Object.entries(lock.packages ?? {}).filter(([key]) => key.startsWith("node_modules/"));
  const hosts = [...new Set(entries.map(([, v]) => { try { return new URL(v.resolved).host; } catch { return null; } }).filter(Boolean))].sort();
  return {
    packages: entries.length,
    hosts,
    library: "pptxgenjs",
    version: lock.packages?.["node_modules/pptxgenjs"]?.version ?? pkg.dependencies?.pptxgenjs ?? "",
    diskMB: pkg.ptInstall?.diskMB ?? null,
  };
}

const digest = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** Bring the installed copy's sources level with the plugin's: a file is copied only when it differs. node_modules and the stamp are left alone. */
export function syncPptx(home, pluginRoot) {
  const from = pptxSource(pluginRoot), to = pptxLayout(home).dir;
  fs.mkdirSync(to, { recursive: true });
  for (const name of PPTX_FILES) {
    const a = path.join(from, name), b = path.join(to, name);
    if (!fs.existsSync(b) || digest(a) !== digest(b)) fs.copyFileSync(a, b);
  }
}

/**
 * Copy the builder in and install its packages. The stamp is removed first
 * and written only after `npm ci` succeeds, so a failed or interrupted
 * install is retried next time. Returns 0 or npm's exit code.
 */
export async function installPptx({ home, pluginRoot, env = process.env, npm = runNpm, log = console.log, warn = console.error }) {
  const at = pptxLayout(home);
  syncPptx(home, pluginRoot);
  if (pptxState(home, pluginRoot) === "ready") return 0;
  log(`agentic-engineering: installing the .pptx builder into ${at.dir} ...`);
  fs.rmSync(at.stamp, { force: true });
  const status = await npm([...NPM_ARGS], { cwd: at.dir, env: childEnv(env) });
  if (status !== 0) {
    warn("agentic-engineering: `npm ci` for the .pptx builder failed. It needs network access the first time; nothing was marked as installed, so running setup --pptx --yes again retries it.");
    return status;
  }
  fs.writeFileSync(at.stamp, lockHash(path.join(pptxSource(pluginRoot), "package-lock.json")) + "\n");
  return 0;
}
