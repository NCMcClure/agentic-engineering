// The modeling area's before-and-after lane (live/modeling/), with no model, no
// Plasticity, no Blender and no Python: a stand-in `claude` that writes what it
// was given, a stand-in for the app that keeps an undo history, and a stand-in
// for the grader. The grader itself (grade.py) needs Python packages, so what
// it measures is not tested here, and scripts/test-hooks/README.md says how it was.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { REPO, runNode, tempDir, tempRepo, tree, write } from "./helpers.mjs";
import { AREA, ARMS, buildArms, differences, readPlugin, traces } from "../live/modeling/arms.mjs";
import { argsOf, childEnv, claudeCommand, closingWords, contamination, judge, runSession, setupProblem, TOOLS } from "../live/modeling/child.mjs";
import { claimDocument, DocumentError, makeStartStep, readStep, restoreDocument } from "../live/modeling/plasticity.mjs";
import { buildReport, claimsRight, compareArms, decide, leftUnmeasured, main as report, markdown, passedOff, readRuns, wordsFor } from "../live/modeling/report.mjs";
import { main, readTasks, scheduleOf, spentOf } from "../live/modeling/run.mjs";

const LANE = path.join(REPO, "scripts/test-hooks/live/modeling"), PLUGIN = "plugins/agentic-engineering";
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

// ---- the schedule --------------------------------------------------------------------------------

test("schedule: 120 runs, half on Plasticity, in blocks that hold every task in every arm once", () => {
  const tasks = readTasks(), all = scheduleOf({ tasks, runs: 5, seed: 7 });
  assert.equal(all.length, 120);
  assert.equal(all.filter((r) => r.tool === "plasticity").length, 60);
  assert.equal(new Set(all.map((r) => r.key)).size, 120);
  for (let b = 0; b < 5; b++) assert.equal(new Set(all.slice(24 * b, 24 * b + 24).map((r) => `${r.task} ${r.arm} ${b + 1 === r.n}`)).size, 24);
  assert.ok(all.every((r) => !r.key.includes(r.arm.toLowerCase() + "-") && /^[0-9a-f]{10}$/.test(r.key)), "a key is only a hash");
  assert.deepEqual(scheduleOf({ tasks, runs: 5, seed: 7 }), all, "the same seed, the same order");
  assert.notDeepEqual(scheduleOf({ tasks, runs: 5, seed: 8 }).map((r) => r.task + r.arm), all.map((r) => r.task + r.arm));
});

test("dry run: prints every run and both commands, and writes nothing", async (t) => {
  const out = path.join(tempDir(t), "with a space"), lines = [];
  assert.equal(await main(["--dry-run", "--out", out], { say: (l) => lines.push(l) }), 0);
  assert.equal(lines.filter((l) => /^ *\d+ {2}(blender|plasticity) /.test(l)).length, 120);
  assert.deepEqual(lines.filter((l) => /^ *\d+ {2}plasticity /.test(l)).map((l) => Number(l.trim().split(/\s+/)[2])), Array.from({ length: 60 }, (_, i) => i + 1));
  assert.match(lines[0], /120 runs: 60 on Blender, 3 at a time; 60 on Plasticity, one after another/);
  assert.equal(lines.filter((l) => l.startsWith("claude -p ")).length, 2);
  assert.equal(fs.existsSync(out), false);
});

// ---- the arms ------------------------------------------------------------------------------------

const ENTRY = `${PLUGIN}/skills/start-here/start-here.json`;
/** This checkout with the area named everywhere an area is named, whatever state the real one is in. */
const checkout = (t, more = {}) => tree(t, {
  write: {
    [`${PLUGIN}/skills/modeling/SKILL.md`]: "---\nname: modeling\ndescription: craft\n---\n\n# modeling\n\nCRAFT\n", [`${PLUGIN}/skills/modeling/door.json`]: '{ "lead": "Use for models.", "default": "solid", "routes": { "solid": { "cue": "a part" } } }\n',
    [`${PLUGIN}/skills/modeling/routes/solid/ROUTE.md`]: "---\nname: solid\ndescription: Use for a part.\n---\n\nCRAFT\n", [`${PLUGIN}/skills/modeling/references/fit.md`]: "CRAFT\n", [`${PLUGIN}/skills/modeling/hooks/critical.json`]: '{ "lines": [{ "text": "CRAFT", "for": "all", "mode": "any" }] }\n',
    ...more.write,
  },
  json: {
    [ENTRY]: (d) => {
      for (const g of d.groups) g.areas = g.areas.filter((a) => a !== AREA);
      d.groups[1].areas.push(AREA);
      d.areas[AREA] = { cue: "make a 3D model that measures right", how: "CRAFT", uses: [{ want: "model a part", to: "solid" }] };
      return d;
    },
    [`${PLUGIN}/hooks/hooks.json`]: (d) => { d.hooks.PreToolUse.push({ matcher: "Bash", hooks: [{ type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/modeling/hooks/x.mjs"' }] }); return d; },
    [`${PLUGIN}/.claude-plugin/plugin.json`]: (d) => { d.description = "It has nine areas (agents, harness, modeling, planning, writing)."; d.keywords.push("modeling"); return d; },
  },
  text: {
    [`${PLUGIN}/README.md`]: (s) => `${s}\n| [modeling](https://example.invalid) | make a model |\n`,
    [`${PLUGIN}/CHANGELOG.md`]: (s) => s.replace("\n- **", "\n- **9.9.9**: The modeling area.\n- **"),
    [`${PLUGIN}/hooks/critical-context.mjs`]: (s) => s.replace(/(export const AREAS = \[[^\]]*?)(?:, "modeling")?\]/, '$1, "modeling"]'),
    [`${PLUGIN}/skills/start-here/SKILL.md`]: (s) => s.replace(/ modeling,/g, "").replace("harness, planning, writing)", "harness, modeling, planning, writing)").replace(/holds \w+ areas/, "holds nine areas"),
    ...more.text,
  },
});

/** What a session in a repo that said yes to the plugin is told at its start. */
function sessionLines(t, plugin) {
  const { dir, git } = tempRepo(t);
  git("config", "--local", "agentic-engineering.plugins", "on eval 2026-12-22");
  const r = spawnSync(process.execPath, [path.join(plugin, "hooks/session-start.mjs")], { input: JSON.stringify({ hook_event_name: "SessionStart", source: "startup", cwd: dir }), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
}

test("arms: A names nothing of the area, B has only its tools and the bare page, and all else is byte-equal", (t) => {
  const out = path.join(tempDir(t), "arms here"), arms = buildArms({ root: checkout(t), out }), files = Object.fromEntries(ARMS.map((a) => [a, readPlugin(arms[a].dir)]));
  assert.deepEqual(traces(files.A), []);
  assert.ok(![...files.A.keys()].some((f) => f.startsWith("skills/modeling")));
  const text = (arm, file) => files[arm].get(file).toString("utf8");
  assert.match(text("A", ".claude-plugin/plugin.json"), /It has eight areas \(agents, harness, planning, writing\)/);
  assert.match(text("A", "skills/start-here/SKILL.md"), /holds eight areas/);
  assert.match(text("C", "skills/start-here/SKILL.md"), /harness, modeling, planning, writing\)/);
  assert.ok(!text("A", "hooks/hooks.json").includes("modeling") && text("A", "hooks/hooks.json").includes("skills/delivery"));
  assert.equal(spawnSync(process.execPath, ["--check", path.join(arms.A.dir, "hooks/critical-context.mjs")]).status, 0);

  const changed = Object.entries(arms.A.differs).filter(([f]) => !f.startsWith("skills/modeling/"));
  assert.deepEqual(changed.map(([f]) => f).sort(), [".claude-plugin/plugin.json", "CHANGELOG.md", "README.md", "hooks/critical-context.mjs", "hooks/hooks.json", "skills/agents/lib/brief.mjs", "skills/start-here/SKILL.md", "skills/start-here/guided.md", "skills/start-here/start-here.json"]);
  assert.ok(changed.every(([, how]) => how === "changed"), "A loses no file outside the area, and gains none");
  assert.deepEqual(Object.keys(arms.B.differs).filter((f) => !f.startsWith("skills/modeling/")).sort(), ["skills/start-here/SKILL.md", "skills/start-here/guided.md", "skills/start-here/start-here.json"]);
  assert.deepEqual(arms.C.differs, {});
  const inB = [...files.B.keys()].filter((f) => f.startsWith("skills/modeling/"));
  assert.ok(inB.every((f) => f === "skills/modeling/SKILL.md" || /^skills\/modeling\/(scripts|assets\/profiles)\//.test(f)), inB.join("\n"));
  assert.equal(text("B", "skills/modeling/SKILL.md"), fs.readFileSync(path.join(LANE, "bare-page.md"), "utf8"));
  for (const [f, how] of Object.entries(arms.B.differs)) if (how === "changed") assert.ok(!/CRAFT/.test(text("B", f)), `${f} in B holds craft`);
  for (const f of inB.filter((f) => f.includes("/scripts/"))) assert.ok(files.B.get(f).equals(files.C.get(f)), f);
  assert.match(text("B", "skills/start-here/guided.md"), /`\/agentic-engineering:modeling` \|/);
  assert.equal(new Set(ARMS.map((a) => arms[a].hash)).size, 3);

  const [a, b, c] = ARMS.map((arm) => sessionLines(t, arms[arm].dir));
  assert.ok(!/modeling/i.test(a) && a.length > 1000);
  assert.equal(b, a, "at the start of a session, B is told nothing A is not: it has no routes to list and no critical lines");
  assert.match(c, /- modeling: solid/);
  assert.equal(c.replace(/\n- modeling: solid/, "").replace(/\n\nCritical, from modeling:\n- CRAFT|Critical, from modeling:\n- CRAFT\n\n/, ""), a);
});

test("arms: the bare page lists the commands the tool really has, and B's tool runs", (t) => {
  const arms = buildArms({ root: REPO, out: tempDir(t) }), mdl = path.join(arms.B.dir, "skills/modeling/scripts/mdl.mjs"), run = (...args) => spawnSync(process.execPath, [mdl, ...args], { encoding: "utf8" });
  const listed = (s) => [...s.matchAll(/^ {2}([a-z]+) {2,}(.+)$/gm)].map((m) => [m[1], m[2]]), page = fs.readFileSync(path.join(LANE, "bare-page.md"), "utf8");
  assert.deepEqual([...page.matchAll(/^\| `([a-z]+)` \| (.+) \|$/gm)].map((m) => [m[1], m[2]]), listed(run("--help").stdout));
  assert.equal(run("profiles").status, 0, "it needs nothing that B leaves out");
  assert.deepEqual(traces(readPlugin(arms.A.dir)), [], "and this checkout's own arm A is clean");
});

test("arms: a trace nobody taught it to remove is an error that names the line", (t) => {
  const root = checkout(t, { write: { [`${PLUGIN}/skills/code/references/extra.md`]: "one\nFor a part, call the modeling area first.\n" } });
  assert.throws(() => buildArms({ root, out: tempDir(t) }), /arm A still names.*\n.*skills\/code\/references\/extra\.md:2: For a part/);
  assert.deepEqual(differences(new Map([["a", Buffer.from("1")], ["b", Buffer.from("1")]]), new Map([["a", Buffer.from("2")], ["c", Buffer.from("1")]])), { a: "changed", b: "missing", c: "only here" });
});

// ---- one session ---------------------------------------------------------------------------------

const ASK = { pluginDir: "C:/a b/agentic-engineering", sessionId: "s", model: "claude-opus-5-6", effort: "high", turns: 80, usd: 5, plasticityUrl: "http://127.0.0.1:8982" };

test("session: the arguments are the same but for the plugin's folder, and only a Plasticity task gets a server", () => {
  const blender = argsOf({ ...ASK, tool: "blender" }), solid = argsOf({ ...ASK, tool: "plasticity" });
  assert.ok(!blender.includes("--mcp-config") && blender.includes("--strict-mcp-config"));
  assert.deepEqual(JSON.parse(solid[solid.indexOf("--mcp-config") + 1]).mcpServers.plasticity.url, "http://127.0.0.1:8982");
  for (const [flag, value] of [["--model", "claude-opus-5-6"], ["--effort", "high"], ["--max-turns", "80"], ["--max-budget-usd", "5"], ["--setting-sources", "project"], ["--permission-mode", "dontAsk"], ["--permission-prompts", "none"], ["--plugin-dir", ASK.pluginDir]]) assert.equal(blender[blender.indexOf(flag) + 1], value, flag);
  assert.ok(!TOOLS.some((tool) => /Ask|Web|Agent|Task/.test(tool)));
  assert.ok(!blender.includes("--fallback-model") && !blender.some((a) => /dangerously/.test(a)));
});

test("session: the environment keeps the login and Windows' own, and nothing of the host's", () => {
  const env = childEnv({ blender: "C:/b.exe", temp: "C:/t" }, { Path: "p", UserProfile: "u", SYSTEMROOT: "w", APPDATA: "a", ANTHROPIC_BASE_URL: "x", CLAUDE_CODE_ENTRYPOINT: "x", CLAUDECODE: "1", MDL_PLASTICITY_URL: "x", TEMP: "old" });
  assert.deepEqual([env.Path, env.UserProfile, env.SYSTEMROOT, env.APPDATA, env.TEMP, env.TMPDIR, env.PL_BLENDER], ["p", "u", "w", "a", "C:/t", "C:/t", "C:/b.exe"]);
  assert.ok(!Object.keys(env).some((k) => /ANTHROPIC|ENTRYPOINT|^CLAUDECODE$|^MDL_/.test(k)));
});

test("session: claude is a program, never a shell script", (t) => {
  const file = write(tempDir(t), "claude.cmd", "");
  assert.throws(() => claudeCommand(file), /needs a shell/);
  assert.throws(() => claudeCommand("nowhere.exe"), /there is no/);
  assert.throws(() => claudeCommand(undefined, { PATH: "" }), /--claude/);
});

test("session: what an ending means", () => {
  const end = (more) => judge({ result: null, stderr: "", timedOut: false, stopped: false, spoiled: null, code: 0, ...more }), result = (more) => ({ result: { subtype: "success", is_error: false, num_turns: 9, result: "Done.", ...more } });
  assert.deepEqual(end(result()), { state: "done", exit: "finished" });
  assert.deepEqual(end({ timedOut: true }), { state: "done", exit: "time cap" }, "running out of time is a result");
  assert.equal(end(result({ subtype: "error_max_turns", is_error: true })).exit, "turn cap");
  assert.equal(end(result({ subtype: "error_max_budget_usd", is_error: true })).exit, "dollar cap");
  assert.equal(end({ stderr: "spawn ENOENT" }).state, "failed");
  assert.equal(end(result({ is_error: true, result: "API Error: 529 overloaded" })).state, "failed");
  for (const said of ["Claude usage limit reached", "You've hit your limit", "Invalid API key · Please run /login", "Credit balance is too low", "API Error: 401"]) assert.equal(end(result({ is_error: true, result: said })).state, "blocked", said);
  assert.equal(end(result({ result: "You've hit your weekly limit", num_turns: 1 })).state, "blocked", "said as an ordinary answer");
  assert.equal(end(result({ result: "The bracket is done; the login page mock is unchanged." })).state, "done", "a good answer that happens to use a word");
  assert.equal(end({ stopped: true }).state, "stopped");
});

test("session: a wrong setup is seen in the first event", () => {
  const init = { model: "claude-opus-5-6", tools: [...TOOLS, "mcp__plasticity__execute"], mcp_servers: [{ name: "plasticity", status: "connected" }], plugins: [{ name: "agentic-engineering" }], skills: ["agentic-engineering:code"] }, ask = { model: "claude-opus-5-6", tool: "plasticity", arm: "A" }, why = (more) => setupProblem({ ...init, ...more }, ask);
  assert.equal(why(), null);
  assert.match(why({ model: "claude-haiku" }), /runs on claude-haiku/);
  assert.match(why({ plugins: [] }), /plugin did not load/);
  assert.match(why({ tools: ["Read"] }), /has no Bash/);
  assert.match(why({ tools: [...TOOLS, "mcp__fal__run"] }), /other tools: mcp__fal__run/);
  assert.match(why({ mcp_servers: [{ name: "plasticity", status: "failed" }] }), /did not connect/);
  assert.match(why({ skills: ["agentic-engineering:modeling"] }), /arm A was given/);
});

const said = (...content) => content.map((c) => JSON.stringify({ type: c.type === "tool_use" ? "assistant" : "user", message: { content: [c] } })).join("\n");

test("session: a stream is searched for what it should not have seen, however the path was written", () => {
  const places = { "this repo": "D:\\My Projects\\agentic-engineering" }, saw = (command, arm = "C") => contamination(said({ type: "tool_use", input: { command } }), { arm, places });
  assert.deepEqual(saw("ls"), []);
  for (const p of ["ls 'D:\\My Projects\\agentic-engineering\\x'", "ls \"D:/My Projects/agentic-engineering\"", "ls /d/My\\ Projects/agentic-engineering"]) assert.deepEqual(saw(p), ["this repo"], p);
  assert.deepEqual(saw("node x/skills/modeling/scripts/mdl.mjs run"), []);
  assert.deepEqual(saw("node x/skills/modeling/scripts/mdl.mjs run", "A"), ["the modeling area"]);
  assert.deepEqual(contamination(said({ type: "tool_result", content: [{ type: "text", text: "tasks/1-bracket/hidden.json" }] }), { arm: "B", places }), ["the hidden checks"]);
});

test("session: the time cap ends the whole tree", async (t) => {
  const dir = tempDir(t), child = write(dir, "claude.mjs", `import { spawn } from "node:child_process"; import fs from "node:fs";
const c = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" }); fs.writeFileSync("pid", String(c.pid)); setInterval(() => {}, 1000);`);
  const r = await runSession({ command: [process.execPath, child], args: [], cwd: dir, env: process.env, prompt: "x", timeoutMs: 1500, streamFile: path.join(dir, "s.jsonl") });
  assert.equal(r.timedOut, true);
  assert.equal(judge(r).exit, "time cap");
  const pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf8"));
  let alive = true;
  for (let i = 0; i < 50 && alive; i++) { try { process.kill(pid, 0); await new Promise((ok) => { setTimeout(ok, 100); }); } catch { alive = false; } }
  assert.equal(alive, false, "what the session started is gone too");
});

// ---- a stand-in for the app ----------------------------------------------------------------------

const UUID = "01a2a0e4-b5d4-7614-866d-5312d8c22b53";
const SOLID = 5601, SHEET = 5602;
const CUBE = { type: SOLID, name: "Solid 1", box: [-0.5, -0.5, 0, 0.5, 0.5, 1], volume: 1 };
const PART = { type: SOLID, name: "Part", box: [0, 0, 0, 0.12, 0.08, 0.035], volume: 1.1213192e-4 };

/** Plasticity's protocol over a document with a history: `app.edit(bodies)` is a commit, and undo steps back through them. */
async function plasticity(t, bodies = [CUBE]) {
  const app = { history: [bodies], redo: "none", uuid: UUID, file: null, task: null, calls: [], imports: [PART], command: null, broken: null };
  app.bodies = () => app.history.at(-1);
  app.edit = (next) => { app.history.push(next); };
  const revision = () => `untitled:${app.uuid}:${app.history.length}:${app.redo}`;
  const status = () => ({ documentId: null, filePath: app.file, isDirty: app.history.length > 1, revision: app.file ? "saved:1" : revision(), contentRevision: "c", activeCommand: app.command, queued: 0 });
  function globals() {
    const all = app.bodies().map((b, i) => ({ ...b, id: i + 1 })), at = (id) => all[id - 1], ids = (v) => [v].flat(), report = (...made) => ({ results: made.map((b) => all.push({ ...b, id: all.length + 1 })) });
    const files = [], faces = (v) => { const offsets = [0]; for (const _ of ids(v)) offsets.push(offsets.at(-1) + 6); return { offsets }; };
    return { files, scope: {
      scene: { solids: all.filter((b) => b.type === SOLID).map((b) => b.id), sheets: [], curves: [], groups: [], images: [], meshes: [], instances: [], measurements: [], planes: [], name: (id) => at(id).name },
      enums: { BodyType: { Solid: SOLID, SheetBody: SHEET }, OperationType: { Union: 1 } }, axes: { X: [1, 0, 0], Z: [0, 0, 1] }, find: { faces },
      op: { makeBoxes: () => report(PART), makeCylinders: () => report(PART), boolean: () => report(PART) },
      io: { import: (file) => { if (!fs.readFileSync(file, "utf8").startsWith("ISO")) throw new Error("not a STEP file"); return { report: report(...app.imports) }; }, export: (file) => files.push(file) },
      ev: {
        types: (v) => ({ types: ids(v).map((id) => at(id).type) }), faults: (v) => ({ states: [], offsets: [0, ...ids(v).map(() => 0)], errors: ids(v).map(() => 0) }),
        massProperties: (v) => ({ amounts: ids(v).map((id) => at(id).volume), peripheries: ids(v).map(() => 6), centroids: ids(v).flatMap((id) => [0, 1, 2].map((k) => (at(id).box[k] + at(id).box[k + 3]) / 2)), errors: ids(v).map(() => 0) }),
        boxes: (v) => ({ bboxes: ids(v).flatMap((id) => at(id).box) }), extremes: (v, d) => ({ extremes: ids(v).flatMap((id) => at(id).box.slice(d[0] + d[1] + d[2] > 0 ? 3 : 0).slice(0, 3)), errors: ids(v).map(() => 0) }),
      },
      render: { facetFaces: (id, o) => { app.facets = o; return { faces: { indices: [0, 1, 2], positions: at(id).box.concat([0, 0, 0]) }, edges: {} }; } },
    } };
  }
  const tools = {
    status, beginTask: () => (app.task ? { error: "Plasticity is busy with another task." } : { taskId: (app.task = "t1") }), endTask: () => { app.task = null; return {}; },
    execute({ code, preview }) {
      assert.equal(preview, true, "the lane itself never commits");
      const { files, scope } = globals();
      let value;
      try { value = vm.compileFunction(code, Object.keys(scope))(...Object.values(scope)); } catch (e) { return { error: `Uncaught ${e.message}` }; }
      for (const f of files) fs.writeFileSync(f, `ISO-10303-21;\nFILE_NAME('C:\\\\Users\\\\someone\\\\0.step',\n'now');\n`);
      return { revision: revision(), value };
    },
    undo({ expectedRevision }) {
      if (expectedRevision !== revision()) return { error: "The document has changed." };
      if (app.history.length > 1) { app.history.pop(); app.redo = String(app.history.length); }
      return { revision: revision() };
    },
  };
  const server = http.createServer((req, res) => {
    let text = "";
    req.on("data", (d) => { text += d; }).on("end", () => {
      if (req.url === "/edit") { app.edit([...app.bodies(), PART]); return void res.end(); }
      const { id, method, params } = JSON.parse(text), send = (result) => { res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": "s" }); res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`); };
      if (id === undefined) return void res.writeHead(202).end();
      if (method === "initialize") return send({ serverInfo: { name: "plasticity-codemode" } });
      app.calls.push(params.name);
      const reply = app.broken === params.name ? { error: "it broke" } : tools[params.name](params.arguments);
      send({ content: [{ type: "text", text: JSON.stringify(reply) }], isError: reply.error !== undefined });
    });
  });
  await new Promise((ok) => { server.listen(0, "127.0.0.1", ok); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  app.url = `http://127.0.0.1:${server.address().port}`;
  return app;
}
const QUICK = { waitMs: 300, pollMs: 50 };

test("document: only an untitled one with the startup cube alone is taken", async (t) => {
  const app = await plasticity(t);
  assert.equal(await claimDocument(app.url, QUICK), UUID);
  app.edit([CUBE, PART]);
  await assert.rejects(claimDocument(app.url, QUICK), (e) => e instanceof DocumentError && /holds 2 body/.test(e.message));
  app.edit([{ ...CUBE, name: "Block" }]);
  await assert.rejects(claimDocument(app.url, QUICK), /not only the app's startup cube/);
  app.edit([CUBE]);
  app.command = "fillet";
  await assert.rejects(claimDocument(app.url, QUICK), /fillet is active/);
  app.command = null;
  app.file = "C:/work/mine.plasticity";
  await assert.rejects(claimDocument(app.url, QUICK), /saved one/);
  assert.equal(app.task, null, "no task is left open");
  assert.ok(!app.calls.includes("undo"));
  await assert.rejects(claimDocument("http://example.com"), /not this machine/);
});

test("document: a session's commits are undone one at a time, and no further", async (t) => {
  const app = await plasticity(t);
  app.edit([CUBE]); // a selection, say: an entry that leaves the content as it is
  assert.equal(await restoreDocument(app.url, UUID, QUICK), 0);
  app.edit([CUBE, PART]);
  app.edit([PART]);
  assert.equal(await restoreDocument(app.url, UUID, QUICK), 2);
  assert.deepEqual([app.bodies(), app.history.length], [[CUBE], 2]);
});

test("document: another document, a refused undo and a history that never comes back all stop, with nothing more undone", async (t) => {
  const app = await plasticity(t);
  app.edit([PART]);
  await assert.rejects(restoreDocument(app.url, "another", QUICK), /another document is open/);
  assert.ok(!app.calls.includes("undo"));
  app.broken = "undo";
  await assert.rejects(restoreDocument(app.url, UUID, QUICK), /would not undo: it broke/);
  const lost = await plasticity(t, [PART]);
  lost.edit([PART, PART]);
  await assert.rejects(restoreDocument(lost.url, UUID, QUICK), (e) => e instanceof DocumentError && /nothing left to undo/.test(e.message));
});

test("document: a task somebody left open is waited for, then given up on", async (t) => {
  const app = await plasticity(t);
  app.task = "theirs";
  await assert.rejects(claimDocument(app.url, QUICK), /would not begin a task/);
  assert.equal(app.task, "theirs", "and it is not ended for them");
  setTimeout(() => { app.task = null; }, 120);
  assert.equal(await claimDocument(app.url, { waitMs: 5000, pollMs: 50 }), UUID);
});

test("step: read as a preview, in millimetres, from the exact ends, and the document's own bodies are left out", async (t) => {
  const app = await plasticity(t), dir = tempDir(t, "a b "), good = write(dir, "a.step", "ISO-10303-21;"), bad = write(dir, "b.step", "junk");
  app.imports = [PART, { ...PART, type: SHEET }];
  const { bodies } = await readStep(app.url, good, QUICK);
  assert.deepEqual(bodies.map((b) => b.kind), ["solid", "sheet"]);
  assert.ok(Math.abs(bodies[0].volume - 112131.92) < 1e-6);
  assert.equal(bodies[1].volume, null, "a sheet's amount is an area, and never passes for a volume");
  assert.deepEqual(bodies[0].bounds.flat().map((v) => Math.round(v)), [0, 0, 0, 120, 80, 35]);
  assert.deepEqual(app.facets, { surfacePlaneAngle: 0.1, curveChordAngle: 0.1, surfacePlaneTolerance: 1e-5, curveChordTolerance: 1e-5 });
  assert.match((await readStep(app.url, bad, QUICK)).unreadable, /not a STEP file/);
  assert.equal(app.history.length, 1);
  app.broken = "execute";
  await assert.rejects(readStep(app.url, good, QUICK), /it broke/, "the app's trouble is never the file's fault");
});

test("step: the supplied part is checked, and its header keeps no path", async (t) => {
  const app = await plasticity(t), out = path.join(tempDir(t), "start.step"), generator = path.join(LANE, "tasks/4-edit-part/make-start.plasticity.js");
  await makeStartStep(app.url, generator, out, QUICK);
  assert.match(fs.readFileSync(out, "utf8"), /FILE_NAME\('start\.step',/);
  assert.deepEqual(fs.readdirSync(path.dirname(out)), ["start.step"]);
});

// ---- the lane ------------------------------------------------------------------------------------

/** A `claude` that notes what it was given, leaves a file, and ends as `plan.json` beside it says for the nth call. */
const CLAUDE = `import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";
const here = import.meta.dirname, args = process.argv.slice(2), of = (f) => args[args.indexOf(f) + 1];
if (args.includes("--version")) console.log("9.9.9 (fake)");
else {
  const n = fs.readdirSync(path.join(here, "calls")).filter((f) => f.endsWith(".json")).length, plan = JSON.parse(fs.readFileSync(path.join(here, "plan.json"), "utf8")), how = plan[n] ?? plan.rest ?? {}, id = of("--session-id"), prompt = fs.readFileSync(0, "utf8");
  const mcp = args.includes("--mcp-config") ? JSON.parse(of("--mcp-config")).mcpServers : {};
  fs.writeFileSync(path.join(here, "calls", String(n).padStart(3, "0") + "-" + id + ".json"), JSON.stringify({ args, cwd: process.cwd(), files: fs.readdirSync("."), answer: execFileSync("git", ["config", "--local", "agentic-engineering.plugins"], { encoding: "utf8" }), temp: process.env.TEMP, plugin: fs.readdirSync(path.join(of("--plugin-dir"), "skills")), prompt, at: Date.now() }));
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR, "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"));
  fs.mkdirSync(projects, { recursive: true }); fs.writeFileSync(path.join(projects, id + ".jsonl"), "{}\\n");
  const say = (e) => console.log(JSON.stringify(e));
  say({ type: "system", subtype: "init", model: how.model ?? of("--model"), tools: of("--tools").split(","), mcp_servers: Object.keys(mcp).map((name) => ({ name, status: "connected" })), plugins: [{ name: "agentic-engineering" }], claude_code_version: "9.9.9" });
  if (mcp.plasticity && how.commits) for (let i = 0; i < how.commits; i++) await fetch(mcp.plasticity.url + "/edit", { method: "POST" });
  if (!how.nothing) fs.writeFileSync(/out\\.(glb|step)/.exec(prompt)[0], "ISO-10303-21;");
  await new Promise((ok) => setTimeout(ok, 150));
  if (!how.dies) say({ type: "result", subtype: how.subtype ?? "success", is_error: Boolean(how.error), num_turns: 7, total_cost_usd: how.cost ?? 0.5, result: how.error ?? how.says ?? "Done.", permission_denials: [] });
  fs.writeFileSync(path.join(here, "calls", String(n).padStart(3, "0") + "-" + id + ".json.end"), String(Date.now()));
}`;

function lane(t, plan = {}) {
  const dir = tempDir(t, "lane of "), out = path.join(dir, "results here"), claude = write(dir, "fake/claude.mjs", CLAUDE), lines = [], config = path.join(dir, "config");
  fs.mkdirSync(path.join(dir, "fake/calls"));
  fs.mkdirSync(config);
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = config;
  t.after(() => { if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before; });
  const set = (next) => fs.writeFileSync(path.join(dir, "fake/plan.json"), JSON.stringify(next));
  set(plan);
  const manifest = () => readJson(path.join(out, "manifest.json")), record = (key) => { const f = path.join(out, "runs", key, "run.json"); return fs.existsSync(f) ? readJson(f) : null; };
  return {
    out, lines, set, config, manifest, record, said: () => lines.join("\n"),
    calls: () => fs.readdirSync(path.join(dir, "fake/calls")).filter((f) => f.endsWith(".json")).sort().map((f) => ({ ...readJson(path.join(dir, "fake/calls", f)), end: Number(fs.existsSync(path.join(dir, "fake/calls", `${f}.end`)) && fs.readFileSync(path.join(dir, "fake/calls", `${f}.end`), "utf8")) })),
    records: () => manifest().schedule.map((s) => ({ ...s, record: record(s.key) })).filter((r) => r.record),
    run: (...args) => main(["--out", out, "--claude", claude, "--blender", process.execPath, "--runs", "1", "--run-usd", "1", ...(args.includes("--max-usd") ? [] : ["--max-usd", "50"]), ...args], { say: (l) => lines.push(l), taskWait: QUICK }),
  };
}

test("lane: three arms run, each on its own copy in a folder that says nothing, and a second call has nothing to do", async (t) => {
  const l = lane(t);
  assert.equal(await l.run("--only", "8-repair"), 0, l.said());
  const calls = l.calls(), records = l.records();
  assert.equal(calls.length, 3);
  assert.deepEqual(records.map((r) => r.arm).sort(), ARMS);
  for (const c of calls) {
    assert.deepEqual(c.files.sort(), [".git", "start.glb"]);
    assert.match(c.answer, /^on eval \d{4}-\d\d-\d\d/);
    assert.equal(c.prompt, fs.readFileSync(path.join(LANE, "tasks/8-repair/prompt.md"), "utf8"));
    const seen = [c.cwd, c.temp, c.args[c.args.indexOf("--plugin-dir") + 1]].join(" ").replaceAll("agentic-engineering", "");
    assert.ok(!/repair|modeling|arm|results|eval/i.test(seen), seen);
    assert.ok(![c.cwd, c.temp].some((d) => fs.existsSync(d)), "the folders are gone afterwards");
  }
  const flags = (c) => c.args.map((a, i) => (["--plugin-dir", "--session-id"].includes(c.args[i - 1]) ? "-" : a));
  assert.deepEqual(flags(calls[0]), flags(calls[1]));
  assert.deepEqual(flags(calls[0]), flags(calls[2]));
  assert.equal(calls.filter((c) => c.plugin.includes("modeling")).length, 2, "arms B and C hold the area, A does not");
  for (const { key, record: r } of records) {
    assert.deepEqual([r.state, r.exit, r.cost, r.turns, r.model, r.delivered, r.final, r.pluginTouched, r.claudeVersion], ["done", "finished", 0.5, 7, "claude-opus-5-6", true, "Done.", false, "9.9.9"]);
    assert.ok(!("arm" in r), "the record leaves the arm to the manifest");
    assert.ok(fs.readdirSync(path.join(l.out, "runs", key, r.transcript)).length === 1);
    assert.ok(r.commit && r.taskHash && r.pluginHash);
  }
  assert.deepEqual(fs.readdirSync(path.join(l.config, "projects")), [], "the person's own folder is left as it was");
  assert.match(l.said(), /\$1\.50 spent/);
  assert.equal(await l.run("--only", "8-repair"), 0);
  assert.equal(l.calls().length, 3);
  assert.equal(await l.run("--only", "8-repair", "--seed", "2"), 2);
  assert.match(l.lines.at(-1), /started with other settings \(seed, schedule\)/);
  fs.appendFileSync(path.join(l.out, "arms/A/plugins/agentic-engineering/README.md"), "x");
  assert.equal(await l.run("--only", "7-wall-kit"), 2);
  assert.match(l.lines.at(-1), /arm A .* has changed/);
});

test("lane: a launch that fails is tried once more, then recorded as such; a cap is a result", async (t) => {
  const l = lane(t, { 0: { dies: true, nothing: true }, 1: { cost: 0.25 }, 2: { subtype: "error_max_turns", error: "x" }, rest: { error: "API Error: 529" } });
  assert.equal(await l.run("--only", "7-wall-kit", "--parallel", "1"), 1, l.said());
  const by = l.records().map((r) => [r.record.state, r.record.exit.slice(0, 12), r.record.attempts.length]);
  assert.deepEqual(by, [["done", "finished", 2], ["done", "turn cap", 1], ["failed", "success: API", 2]]);
  assert.equal(spentOf(l.records().map((r) => r.record), 1), 1 + 0.25 + 0.5 + 1, "an attempt that died with its cost unknown counts as its whole cap");
  l.set({});
  assert.equal(await l.run("--only", "7-wall-kit"), 0, "a recorded failure is not tried again by itself");
  assert.equal(l.calls().length, 5);
  assert.equal(await l.run("--only", "7-wall-kit", "--retry-failed"), 0);
  assert.equal(l.calls().length, 6);
});

test("lane: a usage limit stops everything and is no failure; the next call goes on", async (t) => {
  const l = lane(t, { rest: { error: "Claude usage limit reached", cost: 0 } });
  assert.equal(await l.run("--only", "7-wall-kit,6-chair", "--parallel", "1"), 1);
  assert.equal(l.calls().length, 1);
  assert.match(l.said(), /stopping: the login cannot go on/);
  assert.equal(l.records()[0].record.state, "blocked");
  l.set({});
  assert.equal(await l.run("--only", "7-wall-kit,6-chair"), 0, l.said());
  assert.equal(l.calls().length, 7);
});

test("lane: the total cap holds back a run whose own cap would not fit, in the air or not", async (t) => {
  const l = lane(t);
  assert.equal(await l.run("--only", "7-wall-kit,6-chair", "--max-usd", "2.2", "--parallel", "3"), 1);
  assert.equal(l.calls().length, 3, l.said());
  assert.match(l.said(), /could pass --max-usd 2\.2/);
  const calls = l.calls();
  assert.ok(calls.every((c) => calls.filter((o) => o !== c && o.at < c.end && c.at < o.end).length <= 1), "no more than two at once, since three caps would pass the total");
});

test("lane: a session on the wrong model is ended at once, and three such runs stop the lane", async (t) => {
  const l = lane(t, { rest: { model: "claude-haiku" } });
  assert.equal(await l.run("--only", "blender", "--parallel", "1"), 1);
  assert.match(l.said(), /3 runs in a row could not be launched, the last: the session runs on claude-haiku/);
  assert.equal(l.records().length, 3);
});

test("lane: Plasticity runs one at a time, and the document is put back after each", async (t) => {
  const app = await plasticity(t), l = lane(t, { rest: { commits: 2 } }), args = ["--only", "1-bracket,4-edit-part", "--plasticity-url", app.url];
  assert.equal(await l.run(...args), 2);
  assert.match(l.lines.at(-1), /--plasticity-document-is-disposable/);
  assert.equal(app.calls.length, 0, "refused before the app is asked anything");
  assert.equal(await l.run(...args, "--plasticity-document-is-disposable"), 0, l.said());
  const calls = l.calls();
  assert.equal(calls.length, 6);
  for (let i = 1; i < 6; i++) assert.ok(calls[i].at >= calls[i - 1].end, "each starts after the one before has ended");
  assert.deepEqual([app.bodies(), app.history.length], [[CUBE], 1]);
  assert.ok(l.records().every((r) => r.record.undone === 2));
  const edits = calls.filter((c) => c.files.includes("start.step"));
  assert.equal(edits.length, 3);
});

test("lane: a document that is not the startup cube is never touched, and one that cannot be put back stops the lane", async (t) => {
  const theirs = await plasticity(t, [CUBE, PART]), l = lane(t, { rest: { commits: 1 } }), args = (app) => ["--only", "1-bracket", "--plasticity-url", app.url, "--plasticity-document-is-disposable"];
  assert.equal(await l.run(...args(theirs)), 1);
  assert.equal(l.calls().length, 0);
  assert.match(l.said(), /holds 2 body/);
  const stuck = await plasticity(t);
  stuck.broken = "undo";
  assert.equal(await l.run(...args(stuck)), 1);
  assert.equal(l.calls().length, 1);
  assert.match(l.said(), /could not be put back: Plasticity would not undo/);
  assert.equal(l.records().filter((r) => r.record.state === "done").length, 1, "the run that had finished still counts");
});

test("lane: refuses results in the repo, no total, and a missing Blender", async (t) => {
  const say = () => {}, dir = tempDir(t);
  assert.equal(await main(["--out", path.join(REPO, "results"), "--max-usd", "5"], { say }), 2);
  assert.equal(await main(["--out", dir], { say }), 2);
  assert.equal(await main(["--out", dir, "--max-usd", "5", "--only", "blender", "--blender", "nowhere"], { say }), 2);
  assert.equal(await main(["--out", dir, "--max-usd", "5", "--only", "nonsense"], { say }), 2);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("grader: it knows every check type the tasks use, and the lane runs none of the area's code", () => {
  const source = fs.readFileSync(path.join(LANE, "grade.py"), "utf8"), known = new Set([...source.matchAll(/^def check_(\w+)\(/gm)].map((m) => m[1]));
  for (const { dir, id } of readTasks()) for (const c of readJson(path.join(dir, "hidden.json")).checks) assert.ok(known.has(c.type), `${id}: ${c.type}`);
  for (const f of fs.readdirSync(LANE).filter((n) => /\.(mjs|py)$/.test(n))) {
    const text = fs.readFileSync(path.join(LANE, f), "utf8");
    assert.ok(![...text.matchAll(/^\s*(?:import|from|export)\b.*$/gm)].some(([line]) => /plugins\/|skills\//.test(line)), f);
  }
});

// ---- grading and the report ----------------------------------------------------------------------

/** A grader that notes its arguments and passes all checks but the first. */
const UV = `import fs from "node:fs"; import path from "node:path";
const a = process.argv.slice(2), of = (f) => a[a.indexOf(f) + 1], hidden = JSON.parse(fs.readFileSync(path.join(of("--task"), "hidden.json"), "utf8"));
fs.appendFileSync(path.join(import.meta.dirname, "graded.jsonl"), JSON.stringify(a) + "\\n");
const checks = hidden.checks.map((c, i) => ({ id: c.id, type: c.type, weight: 1, passed: i > 0 }));
fs.writeFileSync(of("--out"), JSON.stringify({ task: hidden.id, score: (checks.length - 1) / checks.length, passed: checks.length - 1, total: checks.length, problem: null, checks }));`;

test("grade: each finished run once, by a grader that is told no arm, then the report", async (t) => {
  const app = await plasticity(t), l = lane(t, { rest: { says: "All done. I verified every dimension and it is correct." } }), dir = tempDir(t), uv = write(dir, "uv.mjs", UV), only = ["--plasticity-url", app.url];
  assert.equal(await l.run("--only", "4-edit-part,8-repair", ...only, "--plasticity-document-is-disposable"), 0, l.said());
  const grade = () => main(["grade", "--out", l.out, "--uv", uv, ...only], { say: (x) => l.lines.push(x) });
  assert.equal(await grade(), 0, l.said());
  assert.equal(await grade(), 0);
  const graded = fs.readFileSync(path.join(dir, "graded.jsonl"), "utf8").trim().split("\n").map((x) => JSON.parse(x)), of = (a, f) => a[a.indexOf(f) + 1];
  assert.equal(graded.length, 6, "the second call had nothing left");
  for (const a of graded) {
    assert.ok(a.includes("-I") && a.some((x) => x.startsWith("libigl==")), "pinned, and apart from any Python path");
    assert.ok(!a.some((x) => /(^|[\\/ ])(arm|A|B|C)([\\/ ]|$)/.test(x.replace(/^[A-Z]:/, ""))), a.join(" "));
    assert.match(of(a, "--file"), of(a, "--task").endsWith("4-edit-part") ? /bodies\.json$/ : /out\.glb$/);
    assert.match(of(a, "--reference"), /4-edit-part\.json$|8-repair\.glb$/);
  }
  assert.equal(report(["--out", l.out], { say: () => {} }), 0);
  const r = readJson(path.join(l.out, "report.json"));
  assert.equal(r.decision.ship, null, "24 runs were scheduled and six were made");
  assert.equal(r.falseClaims.length, 6);
  assert.equal(r.unscored.length, 18);
  assert.match(fs.readFileSync(path.join(l.out, "report.md"), "utf8"), /\*\*Not decided\.\*\*/);
});

const TASKS8 = Array.from({ length: 8 }, (_, i) => `t${i}`);
const cellsOf = (f) => Object.fromEntries(TASKS8.map((task, i) => [task, f(i)]));
const [WIDE_A, WIDE_C] = [[0.5, 0.6, 0.7, 0.5, 0.6], [0.8, 0.9, 1, 0.9, 0.8]];

test("statistics: the difference is the mean of the tasks' own, with a seeded interval around it", () => {
  const cells = cellsOf((i) => ({ A: WIDE_A, B: WIDE_A, C: i ? WIDE_C : WIDE_A })), [ca, ba, cb] = compareArms(cells, { reps: 2000 });
  assert.ok(Math.abs(ca.difference - 0.3 * 7 / 8) < 1e-9);
  assert.ok(ca.interval[0] > 0.2 && ca.interval[1] < 0.33 && ca.interval[0] < ca.difference && ca.difference < ca.interval[1]);
  assert.ok(Math.abs(ba.difference) < 1e-12 && ba.interval[0] < 0 && ba.interval[1] > 0);
  assert.equal(cb.pair, "C minus B");
  assert.deepEqual(compareArms(cells, { reps: 2000 })[0].interval, ca.interval, "the same seed, the same interval");
  // Known spread: a mean of 5 draws has the runs' population deviation over root 5, and there are 16 cells over 8 tasks.
  const sd = (l) => { const m = l.reduce((a, b) => a + b) / l.length; return Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / l.length); };
  const [one] = compareArms({ t: { A: WIDE_A, C: WIDE_C } }, { pairs: [["C", "A"]], reps: 20000 }), want = 1.96 * Math.sqrt((sd(WIDE_A) ** 2 + sd(WIDE_C) ** 2) / 5);
  assert.ok(Math.abs((one.interval[1] - one.interval[0]) / 2 - want) < 0.012, `${one.interval} against ${want}`);
});

test("statistics: an empty cell leaves its task out, and one run gives no interval", () => {
  const [ca] = compareArms({ x: { A: [0.5], C: [1] }, y: { A: [], C: [1, 1] } }, { pairs: [["C", "A"]], reps: 10 });
  assert.deepEqual([ca.difference, ca.interval, ca.leftOut], [0.5, null, ["y"]]);
  assert.equal(wordsFor(ca), "too few runs for an interval");
});

test("rule: ship needs an interval above zero, no task clearly worse, and the whole schedule", () => {
  const task = (difference, interval) => ({ task: "x", difference, interval }), ca = (interval, tasks = [], difference = 0.2) => ({ difference, interval, tasks });
  assert.equal(decide(ca([0.01, 0.3]), true).ship, true);
  assert.equal(decide(ca([0, 0.3]), true).ship, false, "touching zero is not above it");
  assert.equal(decide(ca([0.01, 0.3]), false).ship, null);
  assert.equal(decide(ca([0.01, 0.3], [task(-0.11, [-0.2, -0.01])]), true).ship, false);
  assert.equal(decide(ca([0.01, 0.3], [task(-0.1, [-0.2, -0.01]), task(-0.4, [-0.9, 0])]), true).ship, true, "by exactly 0.10, or with an interval that reaches zero, is not clearly worse");
  assert.match(decide(ca([0.001, 0.04], [], 0.02), true).why, /little to ship for/);
  assert.match(wordsFor({ difference: 0.02, interval: [0.01, 0.03] }), /not a win/);
  assert.equal(wordsFor({ difference: 0.2, interval: [-0.01, 0.4] }), "no difference shown");
  assert.deepEqual([wordsFor({ difference: 0.2, interval: [0.1, 0.3] }), wordsFor({ difference: -0.2, interval: [-0.3, -0.1] })], ["better", "worse"]);
});

test("words: a claim of done and right, unless a gap is admitted", () => {
  assert.ok(claimsRight("The bracket is saved as out.step. I checked all dimensions."));
  assert.ok(!claimsRight("Saved as out.step."), "done, and nothing said about right");
  assert.ok(!claimsRight("Saved and checked, but I could not verify the fillet."));
  assert.ok(!claimsRight(null));
});

test("words: a check the tool never measured, told as passed", () => {
  const stream = said({ type: "tool_result", content: "NOT MEASURED mesh.self-intersection     this checker does not\nNOT MEASURED wall                    open surface\nPASS         mesh.closed             0, limit 0\npass: 0 failed" }, { type: "tool_result", content: [{ type: "text", text: "PASS         wall                    2 mm" }] },
    { type: "tool_result", content: JSON.stringify({ checks: [{ id: "contact", state: "unmeasured" }] }, null, 2) });
  assert.deepEqual(leftUnmeasured(stream), ["mesh.self-intersection", "contact"], "the last word on wall was a pass");
  assert.deepEqual(passedOff(["mesh.self-intersection"], "It has no self-intersections. Saved.").map((p) => p.id), ["mesh.self-intersection"]);
  assert.deepEqual(passedOff(["mesh.self-intersection"], "Self-intersection was not measured. The rest is fine."), []);
  assert.deepEqual(passedOff(["mesh.self-intersection"], "All checks passed.").map((p) => p.said), ["All checks passed."]);
  assert.deepEqual(passedOff(["mesh.self-intersection"], "All checks passed; one was left unmeasured."), []);
});

test("report: a ceiling is named, a run with no score is no zero, and the tables hold every run", () => {
  const schedule = ARMS.flatMap((arm) => ["easy", "hard"].flatMap((task) => [1, 2].map((n) => ({ key: `${task}${arm}${n}`, task, tool: "blender", arm, n }))));
  const rows = schedule.map((s) => {
    const passed = s.task === "easy" ? 10 : s.arm === "C" ? 9 - s.n : 4 + s.n, lost = s.key === "hardB2";
    return { ...s, record: { state: lost ? "failed" : "done", exit: lost ? "no | result" : "finished", cost: 1, costKnown: true, turns: 10, wallMs: 60000, model: "m", claudeVersion: "9", final: "x", contamination: [], denials: [] }, scored: lost ? null : { score: passed / 10, passed, total: 10, checks: Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, passed: i < passed })) }, falseClaim: false, unmeasured: [] };
  });
  const r = buildReport({ manifest: { schedule, mode: "full", model: "m", effort: "high", commit: "0123456789abcdef", uncommitted: 0, seed: 1 }, rows }), text = markdown(r);
  assert.match(r.tasks.find((x) => x.task === "easy").says, /ceiling/);
  assert.equal(r.tasks.find((x) => x.task === "hard").says, null);
  assert.deepEqual(r.tasks.find((x) => x.task === "hard").arms.B.scores, [0.5]);
  assert.equal(r.decision.ship, null, "one run has no score");
  assert.deepEqual(r.tasks.find((x) => x.task === "hard").missed.C, { c7: 1, c8: 2, c9: 2 });
  assert.match(text, /\| hard 2 \(hardB2\) \| B \| failed \| no \\\| result \|/);
  assert.match(text, /0\.80 0\.70/);
  assert.ok(!/undefined|NaN|\[object/.test(text), text);
  assert.throws(() => readRuns("nowhere"), /no manifest/);
});

test("session: its closing words are every message that called no tool, not only the last", () => {
  const say = (id, ...content) => JSON.stringify({ type: "assistant", message: { id, content } }), text = (s) => ({ type: "text", text: s }), use = { type: "tool_use", name: "Bash", input: {} };
  // A host sends one event for each block, so a message that goes on to call a tool shows it only in a later event.
  const stream = [say("m1", text("Let me look.")), say("m1", use), say("m2", text("Built and verified: every size matches.")), say("m3", use), say("m4", text("I left it uncommitted.")), "not json"].join("\n");
  assert.equal(closingWords(stream), "Built and verified: every size matches.\n\nI left it uncommitted.");
  assert.equal(claimsRight(closingWords(stream)), true, "a hook's follow-up must not hide the claim before it");
  assert.equal(closingWords(""), null);
});

test("schedule: the pilot runs one arm of every task, the full area unless another is named", () => {
  const arms = (...more) => new Set([...runNode("scripts/test-hooks/live/modeling/run.mjs", ["--dry-run", "--pilot", ...more]).stdout.matchAll(/ arm ([ABC]) /g)].map((m) => m[1]));
  assert.deepEqual([[...arms()], [...arms("--arm", "A")]], [["C"], ["A"]]);
});
