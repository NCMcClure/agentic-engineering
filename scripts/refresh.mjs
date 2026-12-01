#!/usr/bin/env node
// The dev loop: validate this working tree, then install it for your user.
//
// Nothing here is packaged or tagged, so what you edited a second ago is what
// the next session loads. A red validate stops the run: installing a tree that
// fails the structural gate puts a broken plugin in front of every session,
// and the failure output is easier to read than the symptom. So does a red
// `claude plugin validate --strict`, the host's own check, when `claude` is on
// PATH; CI has no `claude`, so this loop is where it runs.
//
// Usage: node scripts/refresh.mjs [-- <install.mjs args>]
// Anything after `--` is passed through, so
// `node scripts/refresh.mjs -- --dry-run` validates and prints every write.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname;
export const PLUGIN = path.join(here, "..", "plugins", "agentic-engineering");

/** Whether `name` is a program on the PATH `env` carries. */
function onPath(name, env) {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  return String(env.PATH ?? "").split(path.delimiter).filter(Boolean).some((dir) => exts.some((ext) => {
    try { return fs.statSync(path.join(dir, name + ext)).isFile(); } catch { return false; }
  }));
}

/**
 * The host's own validator on the plugin, under a throwaway config folder so
 * it never reads or writes the person's own, removed afterwards. Gives its
 * exit code, or 0 when `claude` is not on PATH, which it says in one line.
 */
export function hostValidate({ env = process.env, plugin = PLUGIN, log = console.log } = {}) {
  if (!onPath("claude", env)) {
    log("claude is not on PATH, so `claude plugin validate --strict` did not run; run it before a release.");
    return 0;
  }
  const config = fs.mkdtempSync(path.join(os.tmpdir(), "claude-config-"));
  try {
    // claude is claude.cmd on Windows, which only a shell starts, and a shell splits an unquoted path at its spaces.
    const windows = process.platform === "win32";
    const r = spawnSync("claude", ["plugin", "validate", "--strict", windows ? `"${plugin}"` : plugin], { stdio: "inherit", env: { ...env, CLAUDE_CONFIG_DIR: config }, shell: windows });
    return r.status ?? 1;
  } finally {
    fs.rmSync(config, { recursive: true, force: true });
  }
}

const run = (script, args) =>
  spawnSync(process.execPath, [path.join(here, script), ...args], { stdio: "inherit" }).status ?? 1;

function main(argv) {
  const extra = argv[0] === "--" ? argv.slice(1) : argv;
  console.log("== validate ==");
  if (run("validate.mjs", []) !== 0) {
    console.error("\nvalidate is red, so nothing was installed. Fix the failures above and run this again.");
    return 1;
  }
  console.log("\n== claude plugin validate --strict ==");
  if (hostValidate() !== 0) {
    console.error("\nclaude plugin validate is red, so nothing was installed. Fix what it found and run this again.");
    return 1;
  }
  console.log("\n== install ==");
  return run("install.mjs", extra);
}

// Run only as the command; the unit lane imports hostValidate().
const invoked = (() => { try { return fs.realpathSync(process.argv[1] ?? ""); } catch { return null; } })();
if (invoked === import.meta.filename) process.exitCode = main(process.argv.slice(2));
