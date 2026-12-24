#!/usr/bin/env node
// The modeling area's one CLI: node mdl.mjs <command> [options]. Each command
// lives in commands/<file>.mjs and is imported only when it runs. Every command
// takes --help and --json. Exit codes: 0 passed, 1 a check or a job failed, 2 a
// usage or environment error.
import { MdlError } from "./lib/core/args.mjs";

const COMMANDS = {
  probe: "which modeling tools are here, their versions, and what each can do",
  run: "run a script in a tool, keep its files, and check the model it made",
  stats: "facts from a tool's own document that an export loses",
  export: "write a tool's document to a file, and check the file",
  capture: "pictures of the model from named views",
  check: "measure a GLB, glTF, STL, OBJ or PLY against a profile and a brief",
  scan: "place a scan of a real object in mm, Z up, and show what is in it",
  fit: "compare a model with a placed scan: what is inside it, what is close",
  profiles: "what each target is held to, and where every limit comes from",
};

const USAGE = `usage: node mdl.mjs <command> [options]    (every command takes --help and --json)

${Object.entries(COMMANDS).map(([name, what]) => `  ${name.padEnd(12)} ${what}`).join("\n")}

Exit codes: 0 passed, 1 a check or a job failed, 2 usage or environment.`;

const [name, ...rest] = process.argv.slice(2);
if (name === "--help" || name === "-h") process.stdout.write(USAGE + "\n");
else if (!name || !Object.hasOwn(COMMANDS, name)) {
  process.stderr.write(`${name ? `unknown command '${name}'\n` : ""}${USAGE}\n`);
  process.exitCode = 2;
} else {
  try {
    const mod = await import(`./commands/${name}.mjs`);
    process.exitCode = await mod.run(rest);
  } catch (e) {
    process.stderr.write(e instanceof MdlError ? `${e.message}\n` : `mdl ${name}: internal error: ${e.stack ?? e}\n`);
    process.exitCode = e instanceof MdlError ? e.code : 2;
  }
}
