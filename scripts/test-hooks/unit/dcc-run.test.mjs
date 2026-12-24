// plugins/agentic-engineering/lib/dcc-run.mjs: finding an external 3D tool,
// building its arguments, and one run of it judged by the result file alone.
// No tool is installed or started here: the spawns are stand-ins, but for one
// run of Node itself, which is a real process with a real timeout. The camera
// wrappers over the same functions are design-camera-native's to test.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import * as dcc from "../../../plugins/agentic-engineering/lib/dcc-run.mjs";
import { tempDir, write } from "./helpers.mjs";

const SOURCE = path.join(import.meta.dirname, "../../../plugins/agentic-engineering/lib/dcc-run.mjs");
const VAR = "MY_BLENDER";
const OK = (extra = {}) => JSON.stringify({ schema: 3, ok: true, tool: "blender", warnings: [], error: null, ...extra });
const judge = (run) => dcc.judgeResult({ tool: "blender", schema: 3, ...run });

/** A file under `dir`, by its full path. */
function put(dir, rel, text = "") {
  write(dir, rel, text);
  return path.join(dir, rel);
}

// ---- finding a tool --------------------------------------------------------------------------

test("a tool is the file its variable names, else the first program on PATH, else null", (t) => {
  const dir = tempDir(t, "dcc-find-");
  const named = put(dir, "own/blender"), first = put(dir, "a/blender");
  put(dir, "b/blender");
  const PATH = [path.join(dir, "empty"), path.join(dir, "a"), path.join(dir, "b")].join(path.delimiter);
  const find = (env, platform = "linux") => dcc.findExe("blender", VAR, { env, platform });
  assert.equal(find({ PATH, [VAR]: named }), named);
  assert.equal(find({ PATH }), first);
  assert.equal(find({ PATH, [VAR]: path.join(dir, "gone") }), null, "a variable that names no file is not papered over by PATH");
  assert.equal(find({}), null);
  const exe = put(dir, "win/blender.exe");
  assert.equal(find({ PATH: path.join(dir, "win") }, "win32"), exe, "Windows adds the extension");
});

test("the Blender Foundation folder is read only on Windows, only when asked for, after the variable and PATH, newest version first", (t) => {
  const dir = tempDir(t, "dcc-installs-");
  const at = (v) => `Blender Foundation/Blender ${v}/blender.exe`;
  put(dir, at("5.9"));
  const newest = put(dir, at("5.10"));
  put(dir, at("4.2"));
  put(dir, "Blender Foundation/Blender 6.0/readme.txt", "what an uninstall left behind");
  put(dir, "Blender Foundation/Blender Launcher/blender.exe");
  const env = { PATH: "", ProgramFiles: dir };
  const find = (over = {}, opts = {}) => dcc.findExe("blender", VAR, { env: { ...env, ...over }, platform: "win32", blenderInstalls: true, ...opts });
  assert.equal(path.normalize(find()), path.normalize(newest), "5.10 is newer than 5.9, and a folder with no blender.exe is passed over");
  assert.equal(find({}, { blenderInstalls: false }), null);
  assert.equal(dcc.findExe("blender", VAR, { env, platform: "win32" }), null, "off unless asked for");
  assert.equal(find({}, { platform: "linux" }), null);
  assert.equal(find({ [VAR]: path.join(dir, "gone") }), null, "a variable that names no file is not papered over by an install");
  const onPath = put(dir, "bin/blender.exe");
  assert.equal(find({ PATH: path.join(dir, "bin") }), onPath);
  assert.equal(find({ ProgramFiles: path.join(dir, "none") }), null);
  assert.equal(find({ ProgramFiles: undefined }), null);
});

test("Blender's version is read from its --version line, and Unreal's from a file beside it", (t) => {
  const calls = [];
  const says = (stdout) => (exe, args) => { calls.push([exe, args]); return { status: 0, stdout }; };
  assert.equal(dcc.blenderVersion("/x/blender", { spawn: says("Blender 5.2.2 LTS\n\tbuild date: 2026-09-15\n") }), "5.2.2 LTS");
  assert.deepEqual(calls[0], ["/x/blender", ["--version"]]);
  assert.equal(dcc.blenderVersion("/x/blender", { spawn: says("Blender 5.0.0\n") }), "5.0.0");
  assert.equal(dcc.blenderVersion("/x/blender", { spawn: says("") }), null);
  assert.equal(dcc.blenderVersion("/x/blender", { spawn: () => ({ status: null, stdout: null, error: new Error("ENOENT") }) }), null);
  const dir = tempDir(t, "dcc-version-");
  const engine = put(dir, "Engine/Binaries/Linux/UnrealEditor-Cmd");
  assert.equal(dcc.unrealVersion(engine), null);
  put(dir, "Engine/Build/Build.version", JSON.stringify({ MajorVersion: 5, MinorVersion: 8, PatchVersion: 3 }));
  assert.equal(dcc.unrealVersion(engine), "5.8.3");
});

// ---- arguments -------------------------------------------------------------------------------

test("Blender's arguments: the .blend and the exit-code flag before --python, and the three run flags left out only on request", () => {
  const paths = { script: "/plugin dir/model.py", job: "/my work/job.json", result: "/my work/result.json" };
  const own = ["--python", paths.script, "--", "--job", paths.job, "--result", paths.result];
  assert.deepEqual(dcc.blenderArgv(paths), ["--background", "--factory-startup", "--python-exit-code", "1", ...own]);
  assert.deepEqual(dcc.blenderArgv({ ...paths, blend: "/my work/a.blend" }), ["--background", "--factory-startup", "/my work/a.blend", "--python-exit-code", "1", ...own]);
  assert.deepEqual(dcc.blenderArgv({ ...paths, blend: "/my work/a.blend", unattended: false }), ["/my work/a.blend", ...own]);
});

test("Unreal's script arguments: one element holds the script and its percent-encoded paths", () => {
  const argv = dcc.unrealScriptArgv({ uproject: "D:\\My Games\\Film.uproject", script: "D:\\plugin dir\\x.py", job: "/my work/j.json", result: "/my work/r.json" });
  assert.deepEqual(argv.slice(0, 3), ["D:\\My Games\\Film.uproject", "-run=pythonscript", "-script=D:/plugin dir/x.py --job /my%20work/j.json --result /my%20work/r.json"]);
  assert.equal(dcc.percentEncode("E:\\A & B\\caf\u00e9 100%.json"), "E:/A%20%26%20B/caf%C3%A9%20100%25.json");
});

// ---- a run and its result --------------------------------------------------------------------

test("the marker a caller names is found under a log prefix, and a line cut short is not a result", () => {
  assert.deepEqual(dcc.parseMarker("start\r\nLogPython: MODEL_RESULT {\"ok\":true}\r\nend\n", "MODEL_RESULT"), { ok: true });
  assert.equal(dcc.parseMarker("MODEL_RESULT {\"ok\":tr", "MODEL_RESULT"), null);
  assert.equal(dcc.parseMarker("CAMERA_RESULT {\"ok\":true}", "MODEL_RESULT"), null);
  assert.equal(dcc.parseMarker(null, "MODEL_RESULT"), null);
});

test("a result is judged by its schema, its tool, its ok and the caller's own match, never by the exit code", () => {
  assert.deepEqual(judge({ status: 0, resultText: OK() }), { ok: true, result: JSON.parse(OK()), warnings: [], problems: [] });
  const exited = judge({ status: 1, resultText: OK({ warnings: ["thin wall"] }) });
  assert.deepEqual([exited.ok, exited.warnings], [true, ["Blender exited 1 after writing a result that says ok", "thin wall"]]);
  const problem = (resultText, more = {}) => { const j = judge({ status: 0, resultText, ...more }); assert.equal(j.ok, false); return j.problems.join("; "); };
  assert.match(problem(null), /^blender wrote no result file \(exit 0\)/);
  assert.match(problem("{ not json"), /result file is not JSON/);
  assert.match(problem("[]"), /does not hold an object/);
  assert.match(problem(OK({ schema: 1 })), /^the result is schema 1, and this command reads schema 3$/);
  assert.match(problem(OK({ tool: "unreal" })), /^the result is from "unreal", not blender$/);
  assert.match(problem(OK({ ok: false, error: "no mesh" })), /^blender reported a failure: no mesh$/);
  assert.match(problem(OK({ ok: "true" })), /reported a failure: no error text/, "only true is ok");
  const match = (result) => (result.job === "new" ? null : "the result is another job's");
  assert.equal(problem(OK({ job: "old" }), { match }), "the result is another job's");
  assert.equal(judge({ status: 0, resultText: OK({ job: "new" }), match }).ok, true);
});

test("a run removes an earlier result first, starts the tool from an argument array, and hands its judge the exit code and the text", (t) => {
  const dir = tempDir(t, "dcc-run-");
  const resultFile = put(dir, "r.json", OK());
  const calls = [];
  const silent = (exe, args, opts) => { calls.push({ exe, args, opts, stale: fs.existsSync(resultFile) }); return { status: 0, stdout: `${"early\n".repeat(20)}nothing happened\n`, stderr: "a warning\n" }; };
  const missing = dcc.runJob({ exe: "/x/blender", args: ["a b", "c"], resultFile, judge, spawn: silent });
  assert.deepEqual([missing.ok, missing.result, calls[0].stale], [false, null, false], "the result an earlier run left is not this run's");
  assert.match(missing.log, /nothing happened\n+a warning$/);
  assert.equal(missing.log.split("\n").length, 12, "the last lines, not the whole log");
  assert.deepEqual([calls[0].exe, calls[0].args, calls[0].opts.shell, calls[0].opts.timeout], ["/x/blender", ["a b", "c"], undefined, undefined]);
  const seen = [];
  let clock = 0;
  const run = dcc.runJob({ exe: "x", args: [], resultFile, judge: (r) => { seen.push(r); return judge(r); }, now: () => (clock += 1500),
    spawn: () => { fs.writeFileSync(resultFile, OK()); return { status: 1, stdout: "noise", stderr: "" }; } });
  assert.deepEqual([run.ok, run.status, run.seconds, run.log], [true, 1, 1.5, ""]);
  assert.deepEqual(seen, [{ status: 1, resultText: OK() }]);
  const dead = dcc.runJob({ exe: "/no/blender", args: [], resultFile, judge, spawn: () => ({ status: null, error: new Error("spawn ENOENT") }) });
  assert.deepEqual([dead.ok, dead.status], [false, null]);
  assert.match(dead.problems[0], /^blender could not be started: spawn ENOENT$/);
});

test("a tool stopped by the timeout has failed, even with an ok result on disk, and its last lines come back", (t) => {
  const resultFile = path.join(tempDir(t, "dcc-timeout-"), "r.json");
  const script = "require('node:fs').writeFileSync(process.argv[1], process.argv[2]); console.log('still working'); setInterval(() => {}, 1000)";
  const run = dcc.runJob({ exe: process.execPath, args: ["-e", script, resultFile, OK()], resultFile, judge, timeout: 3000 });
  assert.equal(fs.existsSync(resultFile), true, "the stand-in wrote its result before it was stopped");
  assert.equal(run.ok, false);
  assert.match(run.problems[0], /was stopped after [\d.]+ s, before it finished/);
  assert.equal(run.log, "still working");
});

// ---- the source ------------------------------------------------------------------------------

test("the source holds no call that ends the process and no shell, and imports nothing from an area", () => {
  const text = fs.readFileSync(SOURCE, "utf8");
  assert.equal(text.includes(["process", "exit("].join(".")), false, "set an exit code and let Node unwind");
  assert.equal(/shell:\s*true|\bexecSync\b|\bexecFile|[^.\w]exec\(/.test(text), false, "a tool starts from an argument array, never through a shell");
  assert.equal(/[\u2013\u2014]/.test(text), false, "no dash characters");
  assert.deepEqual([...text.matchAll(/\bfrom "([^"]+)"/g)].map((m) => m[1]).filter((m) => !m.startsWith("node:")), []);
});
