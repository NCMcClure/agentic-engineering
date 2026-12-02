// refresh.mjs runs the host's own validator between the gate and the install,
// when `claude` is on PATH. A stand-in `claude` on a PATH of the test's own
// says what it was called with, so neither path needs the real CLI.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { hostValidate } from "../../refresh.mjs";
import { tempDir, write } from "./helpers.mjs";

/** A `claude` that records its arguments and its config folder, and exits with `code`. */
function standIn(t, code) {
  const bin = tempDir(t, "bin-"), out = path.join(bin, "called.json");
  const script = write(bin, "claude.mjs", `import fs from "node:fs";\nconst dir = process.env.CLAUDE_CONFIG_DIR;\nfs.writeFileSync(${JSON.stringify(out)}, JSON.stringify({ args: process.argv.slice(2), dir, there: Boolean(dir) && fs.existsSync(dir) }));\nprocess.exitCode = ${code};\n`);
  if (process.platform === "win32") write(bin, "claude.cmd", `@"${process.execPath}" "${script}" %*\r\n`);
  else fs.chmodSync(write(bin, "claude", `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`), 0o755);
  return { env: { ...process.env, PATH: bin }, called: () => JSON.parse(fs.readFileSync(out, "utf8")) };
}

test("with no claude on PATH it says so in one line and lets the install go on", (t) => {
  const said = [];
  assert.equal(hostValidate({ env: { ...process.env, PATH: tempDir(t, "empty-") }, log: (line) => said.push(line) }), 0);
  assert.equal(said.length, 1);
  assert.match(said[0], /^claude is not on PATH, so `claude plugin validate --strict` did not run/);
});

test("with claude on PATH it validates the plugin strictly under a throwaway config folder, removed afterwards", (t) => {
  const { env, called } = standIn(t, 0);
  const plugin = tempDir(t, "plugin-");
  assert.equal(hostValidate({ env, plugin, log: () => assert.fail("nothing to say when claude is there") }), 0);
  const call = called();
  assert.deepEqual(call.args.map((a) => a.replace(/^"|"$/g, "")), ["plugin", "validate", "--strict", plugin]);
  assert.ok(call.there, "the config folder existed while claude ran");
  assert.notEqual(call.dir, process.env.CLAUDE_CONFIG_DIR, "never the person's own config");
  assert.equal(fs.existsSync(call.dir), false, "and is gone after");
});

test("a red claude plugin validate stops the run with its exit code", (t) => {
  const { env } = standIn(t, 1);
  assert.equal(hostValidate({ env, plugin: tempDir(t, "plugin-"), log: () => {} }), 1);
});
