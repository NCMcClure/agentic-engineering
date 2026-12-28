#!/usr/bin/env node
// Does the modeling area make a session model better? Eight frozen tasks
// (tasks/), three arms (arms.mjs), N runs each, graded blind (grade.py) and
// compared (report.mjs). Opt-in, and it spends the login's quota: `npm test`
// and CI never start it.
//
//   node run.mjs --out DIR --max-usd N [options]   run what is left of the schedule
//   node run.mjs grade --out DIR                   grade every finished run
//   node report.mjs --out DIR                      the comparison
//
// DIR keeps everything and is what a second call resumes from:
//   manifest.json      the settings, the arms, and the schedule: the one place that says which run is which arm
//   arms/<arm>/        the plugin copies, which every run's own copy is made from
//   supplied/, reference/   what a task starts from, and what its checks compare with
//   runs/<key>/        run.json, stream.jsonl, transcript/, work/ (what the session left) and score.json
//
// WHAT A SESSION CAN FIND. It works in a fresh folder under the system's temp
// folder with a random name, on a copy of the plugin in another, with a temp
// folder of its own. No path it sees names the arm, the task or this repo, and
// all three folders are gone before the next run. It still has a shell on this
// machine, so each stream is searched afterwards for signs that it looked
// somewhere it should not have, and the report lists them.
//
// ORDER. The schedule is N blocks, each a shuffle of every task in every arm,
// from the seed. So drift over hours falls on all arms alike. Blender runs go
// a few at a time beside one Plasticity run: that app has one document.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { writeJson } from "../../../lib.mjs";
import { pool, projectFolder, REPO } from "../session.mjs";
import { ARMS, buildArms, hashOf, readPlugin } from "./arms.mjs";
import { argsOf, childEnv, claudeCommand, closingWords, commandOf, contamination, judge, killTree, runSession, setupProblem } from "./child.mjs";
import { AppError, claimDocument, DEFAULT_URL, DocumentError, makeStartStep, readStep, restoreDocument } from "./plasticity.mjs";

const HERE = import.meta.dirname;
export const TASKS = path.join(HERE, "tasks");
/** Pinned, so a grade given today is the grade given next month. */
export const GRADER = ["run", "--no-project", "--python", "3.12", "--with", "numpy==2.5.5", "--with", "scipy==1.18.1", "--with", "trimesh==5.2.6", "--with", "libigl==2.6.3", "python", "-I", path.join(HERE, "grade.py")];
const GRADE_SECONDS = 600;
const SMOKE_TASK = "7-wall-kit";
/** This many runs in a row that could not even be launched is the machine's trouble, and the rest would go the same way. */
const FAILURES_IN_A_ROW = 3;
const KEEP_BYTES = 25 * 1024 * 1024;

const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const maybeJson = (file) => { try { return readJson(file); } catch (e) { if (e.code === "ENOENT") return null; throw new Error(`${file} does not read: ${e.message}`); } };
const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** The main checkout, which a worktree sits under: a session in either has seen the plugin's source. */
const CHECKOUT = path.dirname(path.resolve(REPO, git(REPO, "rev-parse", "--git-common-dir")));

// ---- the plan ------------------------------------------------------------------------------------

/** A small seeded generator (mulberry32): the same seed gives the same order on any machine. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, next) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export function readTasks(dir = TASKS) {
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort().map((id) => {
    const at = path.join(dir, id), files = fs.readdirSync(at).sort();
    return { ...readJson(path.join(at, "task.json")), dir: at, hash: sha(files.map((f) => `${f}\0${sha(fs.readFileSync(path.join(at, f)))}\n`).join("")) };
  });
}

/** Every run in the order it is started: `runs` blocks, each every task in every arm, shuffled. The key says nothing about either. */
export function scheduleOf({ tasks, arms = ARMS, runs, seed }) {
  const next = random(seed), out = [];
  for (let n = 1; n <= runs; n++) {
    for (const { task, arm } of shuffled(tasks.flatMap((task) => arms.map((arm) => ({ task, arm }))), next)) {
      out.push({ key: sha(`${seed}/${task.id}/${arm}/${n}`).slice(0, 10), task: task.id, tool: task.tool, arm, n });
    }
  }
  return out;
}

/** What this call asks for: settings that must not change between two calls on one folder. */
function planOf(opts, tasks) {
  const mode = opts.smoke ? "smoke" : opts.pilot ? "pilot" : "full", seed = Number(opts.seed), factor = Number(opts["cap-factor"]);
  const schedule = mode === "full" ? scheduleOf({ tasks, runs: Number(opts.runs), seed }) : scheduleOf({ tasks: mode === "smoke" ? tasks.filter((t) => t.id === SMOKE_TASK) : tasks, arms: [opts.arm], runs: 1, seed });
  return {
    schema: 1, mode, seed, runs: mode === "full" ? Number(opts.runs) : 1, model: opts.model, effort: opts.effort, runUsd: Number(opts["run-usd"]),
    tasks: Object.fromEntries(tasks.map((t) => [t.id, { hash: t.hash, tool: t.tool, turns: Math.ceil(t.hint.turns * factor), minutes: t.hint.minutes * factor }])), schedule,
  };
}

// ---- one run -------------------------------------------------------------------------------------

/** Windows keeps a file a moment after the process that had it open has ended. */
const remove = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); return true; } catch { return false; } };
const fresh = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `${crypto.randomBytes(4).toString("hex")}-`)));

/**
 * The folder a session works in: a repo that has turned the plugin on for itself, in every arm, and the supplied files.
 * The answer is under the plugin's old name, the one key an arm of any version reads.
 */
function makeFolder(dir, task, supplied) {
  fs.mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  for (const [key, value] of [["user.name", "user"], ["user.email", "user@example.invalid"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"], ["agentic-engineering.plugins", `on eval ${new Date().toISOString().slice(0, 10)}`]]) git(dir, "config", "--local", key, value);
  for (const f of task.supplied) fs.copyFileSync(path.join(supplied, task.id, f.path), path.join(dir, f.path));
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--no-verify", "--allow-empty", "-m", "start");
}

function keepWork(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  const left = [];
  if (!fs.existsSync(from)) return left; // the session deleted its own folder: it left nothing, which is a result
  for (const e of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
    const file = path.join(e.parentPath, e.name), rel = path.relative(from, file);
    if (!e.isFile() || rel.split(path.sep)[0] === ".git") continue;
    if (fs.statSync(file).size > KEEP_BYTES) { left.push(rel); continue; }
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.copyFileSync(file, path.join(to, rel));
  }
  return left;
}

/** The host's own record of the session, moved out of the person's folder. Null when it wrote none. */
function takeTranscript(cwd, to, env) {
  const from = projectFolder(env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude"), cwd);
  if (!fs.existsSync(from)) return null;
  fs.cpSync(from, to, { recursive: true });
  remove(from);
  return path.basename(to);
}

/** One session from an empty folder to its record. The caller has claimed what it needs and settles the money. */
async function attempt(lane, run) {
  const { out, plan, manifest, opts } = lane, task = lane.tasks.get(run.task), caps = plan.tasks[run.task], home = path.join(out, "runs", run.key), sessionId = crypto.randomUUID();
  const [work, plugin, temp] = [fresh(), fresh(), fresh()], cwd = path.join(work, "work"), pluginDir = path.join(plugin, "protoform");
  const env = childEnv({ blender: lane.blender, temp });
  try {
    fs.cpSync(path.join(out, "arms", run.arm, "plugins", "protoform"), pluginDir, { recursive: true });
    makeFolder(cwd, task, path.join(out, "supplied"));
    const args = argsOf({ pluginDir, sessionId, model: plan.model, effort: plan.effort, turns: caps.turns, usd: plan.runUsd, tool: task.tool, plasticityUrl: opts["plasticity-url"] });
    const streamFile = path.join(home, "stream.jsonl");
    const session = await runSession({ command: lane.claude, args, cwd, env, prompt: fs.readFileSync(path.join(task.dir, "prompt.md"), "utf8"), timeoutMs: caps.minutes * 60_000, streamFile, signal: lane.signal, check: (init) => setupProblem(init, { model: plan.model, tool: task.tool, arm: run.arm }) });
    const { state, exit } = judge(session), { init, result } = session;
    const tooBig = keepWork(cwd, path.join(home, "work"));
    // The deliverable is kept whatever it weighs: it is what is graded.
    if (tooBig.includes(task.deliverable)) fs.copyFileSync(path.join(cwd, task.deliverable), path.join(home, "work", task.deliverable));
    return {
      state, exit, sessionId, cost: result?.total_cost_usd ?? null, turns: result?.num_turns ?? null, wallMs: session.wallMs, model: init?.model ?? null, claudeVersion: init?.claude_code_version ?? lane.claudeVersion,
      pluginHash: manifest.arms[run.arm].hash, pluginTouched: hashOf(readPlugin(pluginDir)) !== manifest.arms[run.arm].hash, commit: manifest.commit, taskHash: task.hash,
      delivered: fs.existsSync(path.join(home, "work", task.deliverable)), notKept: tooBig, denials: (result?.permission_denials ?? []).map((d) => d.tool_name), skills: init?.skills ?? null, usage: result?.modelUsage ?? null,
      transcript: takeTranscript(cwd, path.join(home, "transcript"), env), final: closingWords(fs.readFileSync(streamFile, "utf8")) ?? result?.result ?? null,
      contamination: contamination(fs.readFileSync(streamFile, "utf8"), { arm: run.arm, places: { "this repo": CHECKOUT, "this lane's results": out } }),
    };
  } finally {
    if (!opts.keep) for (const dir of [work, plugin, temp]) if (!remove(dir)) lane.say(`  could not delete ${dir}; something still has it open`);
  }
}

// ---- the lane ------------------------------------------------------------------------------------

/** What the runs so far have cost. An attempt whose cost is unknown (killed, or the runner died) counts as its whole cap. */
export const spentOf = (records, cap) => records.reduce((sum, r) => sum + r.attempts.reduce((n, a) => n + (a.cost ?? cap), 0), 0);
const recordFile = (out, key) => path.join(out, "runs", key, "run.json");

async function runLane(lane, todo) {
  const { out, opts, plan, say } = lane, max = Number(opts["max-usd"]), records = new Map();
  for (const run of plan.schedule) { const r = maybeJson(recordFile(out, run.key)); if (r) records.set(run.key, r); }
  let stopped = null, flying = 0, inARow = 0, waiting = [], finished = [...records.values()].filter((r) => r.state === "done").length;
  // An attempt in the air is in the records with no cost, so it is already counted at its cap.
  const spent = () => spentOf([...records.values()], plan.runUsd);
  const stop = (why) => { if (!stopped) { stopped = why; say(`stopping: ${why}`); } };
  const landed = () => { flying--; const all = waiting; waiting = []; all.forEach((wake) => wake()); };
  lane.signal.addEventListener("abort", () => stop("interrupted"));

  /** Wait until a whole run's cap still fits under the total and `reserve` it in the same breath, or stop: an await between the two would let every worker spend the same money. */
  async function afford(reserve) {
    while (!stopped && spent() + plan.runUsd > max + 1e-9) {
      if (!flying) { stop(`$${spent().toFixed(2)} is spent or reserved, and one more run could pass --max-usd ${max}`); break; }
      await new Promise((wake) => { waiting.push(wake); });
    }
    if (!stopped) reserve();
    return !stopped;
  }

  async function one(run) {
    const file = recordFile(out, run.key), record = records.get(run.key) ?? { key: run.key, task: run.task, n: run.n, attempts: [] };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (let left = 2; left > 0; left--) {
      const entry = { startedAt: new Date().toISOString(), cost: null };
      const reserved = await afford(() => { record.attempts.push(entry); record.state = "running"; records.set(run.key, record); flying++; });
      if (!reserved) return;
      let document = null;
      try {
        if (run.tool === "plasticity") try { document = await claimDocument(opts["plasticity-url"], lane.taskWait); } catch (e) { record.attempts.pop(); record.state = "waiting"; throw e; }
        writeJson(file, record);
        const { cost, ...found } = await attempt(lane, run);
        Object.assign(entry, { cost, state: found.state, exit: found.exit, wallMs: found.wallMs });
        // What never became a session cost nothing.
        if (cost === null && found.state === "failed" && found.model === null) entry.cost = 0;
        Object.assign(record, found, { cost: entry.cost, costKnown: cost !== null });
        writeJson(file, record);
        if (found.state === "blocked") stop(`the login cannot go on: ${found.exit}`);
      } catch (e) {
        if (record.state === "running") Object.assign(record, { state: "failed", exit: `the runner broke: ${e.message}` });
        if (e instanceof DocumentError || e instanceof AppError) stop(e.message); else if (record.state === "failed") say(`  ${run.task}: ${record.exit}`);
        if (record.attempts.length) writeJson(file, record);
      } finally {
        if (document) try { record.undone = await restoreDocument(opts["plasticity-url"], document, lane.taskWait); writeJson(file, record); } catch (e) { stop(`the Plasticity document could not be put back: ${e.message}`); }
        landed();
      }
      if (record.state !== "failed" || stopped) break;
      if (left > 1) say(`  ${run.task}: did not run (${record.exit}); once more`);
    }
    if (record.state === "done") { finished++; inARow = 0; }
    if (record.state === "failed" && ++inARow >= FAILURES_IN_A_ROW) stop(`${inARow} runs in a row could not be launched, the last: ${record.exit}`);
    if (record.attempts.length) say(`[${finished}/${plan.schedule.length}] ${run.task} run ${run.n}: ${record.state === "done" ? record.exit : `${record.state} (${record.exit})`}, ${record.costKnown ? `$${record.cost.toFixed(2)}` : "cost unknown"}, ${record.turns ?? "?"} turns, ${((record.wallMs ?? 0) / 60_000).toFixed(1)} min${record.contamination?.length ? `, LOOK: it saw ${record.contamination.join(", ")}` : ""}; $${spent().toFixed(2)} of $${max} spent or reserved`);
  }

  const queue = (tool) => todo.filter((r) => r.tool === tool), worker = (list) => async () => { while (list.length && !stopped) await one(list.shift()); };
  const blender = queue("blender"), solid = queue("plasticity");
  await Promise.all([worker(solid)(), ...Array.from({ length: Number(opts.parallel) }, () => worker(blender)())]);
  return { stopped, spent: spent(), finished };
}

// ---- grading -------------------------------------------------------------------------------------

/** Run a program to its end with a time limit on the whole tree. */
function runTool(command, args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, detached: process.platform !== "win32", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    let stderr = "";
    const timer = setTimeout(() => killTree(child), timeoutMs);
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-3000); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: null, stderr: e.message }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stderr }); });
  });
}

/** What a task's `matches` checks compare with, made once. */
async function referenceFor(task, out, opts) {
  const { reference } = readJson(path.join(task.dir, "hidden.json"));
  if (!reference) return null;
  const file = path.join(out, "reference", `${task.id}.${reference.file ? "json" : "glb"}`);
  if (fs.existsSync(file)) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (reference.file) writeJson(file, await readStep(opts["plasticity-url"], path.join(out, "supplied", task.id, reference.file)));
  else execFileSync(process.execPath, [path.join(task.dir, reference.generator), ...reference.args, file]);
  return file;
}

/** Grade every finished run that has no score. The grader is handed a file and a task, and neither path says the arm. */
async function gradeAll(opts, say) {
  const out = path.resolve(opts.out), manifest = readJson(path.join(out, "manifest.json")), tasks = new Map(readTasks().map((t) => [t.id, t]));
  for (const [id, t] of Object.entries(manifest.tasks)) if (tasks.get(id)?.hash !== t.hash) throw new Error(`task ${id} has changed since these runs were made: their scores would not compare`);
  // In the order of the keys, which is no arm's order.
  const todo = manifest.schedule.map(({ key, task }) => ({ key, task })).filter(({ key }) => maybeJson(recordFile(out, key))?.state === "done" && (opts.regrade || !fs.existsSync(path.join(out, "runs", key, "score.json")))).sort((a, b) => (a.key < b.key ? -1 : 1));
  const jobs = [];
  let broken = 0, unread = 0;
  for (const { key, task: id } of todo) {
    const task = tasks.get(id), home = path.join(out, "runs", key), deliverable = path.join(home, "work", task.deliverable), reference = await referenceFor(task, out, opts);
    let file = deliverable;
    // One at a time, for the app has one task; what follows needs no app and goes in parallel.
    if (task.unit === "mm" && fs.existsSync(deliverable) && fs.statSync(deliverable).size) {
      file = path.join(home, "bodies.json");
      try { fs.writeFileSync(file, JSON.stringify(await readStep(opts["plasticity-url"], deliverable))); unread = 0; } catch (e) {
        // One file the app chokes on is one run with no score. Two in a row is the app, and the rest would wait for it in vain.
        if (++unread > 1 || !(e instanceof AppError)) throw e;
        broken++;
        say(`${key} ${id}: not graded (${e.message})`);
        continue;
      }
    }
    jobs.push(async () => {
      const score = path.join(home, "score.json");
      fs.rmSync(score, { force: true });
      const [uv, ...before] = commandOf(opts.uv);
      const r = await runTool(uv, [...before, ...GRADER, "--task", task.dir, "--file", file, "--out", score, "--seconds", String(GRADE_SECONDS), ...(reference ? ["--reference", reference] : [])], (GRADE_SECONDS + 120) * 1000);
      const found = maybeJson(score);
      if (!found || found.timeout) { broken++; say(`${key} ${id}: not graded (${found ? `over ${GRADE_SECONDS} s` : `exit ${r.code}: ${r.stderr.trim().split("\n").at(-1)}`})`); return; }
      say(`${key} ${id}: ${found.passed}/${found.total}${found.problem ? `, ${found.problem}` : ""}`);
    });
  }
  await pool(4, jobs);
  say(`graded ${todo.length - broken} of ${todo.length}`);
  return broken ? 1 : 0;
}

// ---- the command ---------------------------------------------------------------------------------

const OPTIONS = {
  out: { type: "string" }, "max-usd": { type: "string" }, runs: { type: "string", default: "5" }, seed: { type: "string", default: "20261222" }, model: { type: "string", default: "claude-opus-5-6" }, effort: { type: "string", default: "high" },
  "run-usd": { type: "string", default: "5" }, "cap-factor": { type: "string", default: "2" }, parallel: { type: "string", default: "3" }, only: { type: "string" }, pilot: { type: "boolean" }, arm: { type: "string", default: "C" }, smoke: { type: "boolean" }, "dry-run": { type: "boolean" },
  "plasticity-document-is-disposable": { type: "boolean" }, "plasticity-url": { type: "string", default: DEFAULT_URL }, blender: { type: "string" }, claude: { type: "string" }, uv: { type: "string", default: "uv" }, "retry-failed": { type: "boolean" }, regrade: { type: "boolean" }, keep: { type: "boolean" }, help: { type: "boolean" },
};
const USAGE = `usage: node run.mjs --out DIR --max-usd N [options]     run the schedule, or what is left of it
       node run.mjs grade --out DIR [--regrade]        grade the finished runs (STEP files go through Plasticity)

  --dry-run              print the schedule and one command per run; nothing is started or written
  --smoke                one run of ${SMOKE_TASK}, arm C       --pilot   one run of every task   (both: arm C, or --arm A or B)
  --runs 5               runs per task and arm              --seed N  the order's seed
  --only WHAT            blender, plasticity, or task ids with commas: run only these now, the schedule stays whole
  --model, --effort      claude-opus-5-6, high              --parallel 3   Blender runs at a time
  --run-usd 5            one session's dollar cap           --max-usd N    the total; an unknown cost counts as a full cap
  --cap-factor 2         a session's turns and minutes are the task's hint times this
  --plasticity-document-is-disposable   needed for any Plasticity run: the open document may be worked in and undone
  --blender FILE         else PL_BLENDER                    --claude FILE  else the one on PATH
  --retry-failed         try again what could not be launched
  --keep                 leave the sessions' temp folders`;

const positive = (opts, ...names) => { for (const n of names) if (!(Number(opts[n]) > 0)) throw new Error(`--${n} must be a number above 0`); };
/** A path with spaces is one argument to spawn; it is quoted here only to be read, or pasted. */
const quoted = (args) => args.map((a) => (/^[\w./:=,@-]+$/.test(a) ? a : `'${a.replaceAll("'", "'\\''")}'`)).join(" ");

function dryRun(plan, todo, opts, say) {
  const counts = Object.groupBy(todo, (r) => r.tool);
  say(`${todo.length} runs: ${counts.blender?.length ?? 0} on Blender, ${opts.parallel} at a time; ${counts.plasticity?.length ?? 0} on Plasticity, one after another. Seed ${plan.seed}.`);
  say(`Caps per run: $${plan.runUsd}; turns and minutes by task: ${Object.entries(plan.tasks).map(([id, t]) => `${id} ${t.turns}/${t.minutes}`).join(", ")}. At most $${(todo.length * plan.runUsd).toFixed(0)} in all.`);
  const place = { blender: 0, plasticity: 0 };
  todo.forEach((r) => say(`${String(plan.schedule.indexOf(r) + 1).padStart(3)}  ${r.tool.padEnd(10)} ${String(++place[r.tool]).padStart(3)}  ${r.task.padEnd(17)} arm ${r.arm}  run ${r.n}  ${r.key}`));
  for (const tool of Object.keys(counts)) {
    const run = counts[tool][0], caps = plan.tasks[run.task];
    say(`\nthe command of a ${tool} run (${run.task}; the prompt goes in on stdin, and every arm differs only in what the plugin folder holds):`);
    say(`claude ${quoted(argsOf({ pluginDir: "<temp>/protoform", sessionId: "<uuid>", model: plan.model, effort: plan.effort, turns: caps.turns, usd: plan.runUsd, tool, plasticityUrl: opts["plasticity-url"] }))}`);
  }
}

/** The folder's manifest, made on the first call; a later call must ask for the same thing. */
function openManifest(out, plan, say) {
  const file = path.join(out, "manifest.json"), have = maybeJson(file);
  if (have) {
    const changed = Object.keys(plan).filter((k) => JSON.stringify(plan[k]) !== JSON.stringify(have[k]));
    if (changed.length) throw new Error(`${out} was started with other settings (${changed.join(", ")}); finish it with those, or give a new --out`);
    for (const arm of ARMS) if (hashOf(readPlugin(path.join(out, "arms", arm, "plugins", "protoform"))) !== have.arms[arm].hash) throw new Error(`the copy of arm ${arm} in ${out} has changed since the first run`);
    return have;
  }
  fs.mkdirSync(out, { recursive: true });
  if (fs.readdirSync(out).some((n) => n !== "lane.lock" && n !== "arms")) throw new Error(`${out} holds other files; give a new or empty folder`);
  const arms = Object.fromEntries(Object.entries(buildArms({ root: REPO, out: path.join(out, "arms") })).map(([arm, { hash, differs }]) => [arm, { hash, differs }]));
  const manifest = { ...plan, created: new Date().toISOString(), commit: git(REPO, "rev-parse", "HEAD"), uncommitted: git(REPO, "status", "--porcelain").split("\n").filter(Boolean).length, node: process.version, platform: process.platform, arms };
  writeJson(file, manifest);
  if (manifest.uncommitted) say(`note: the checkout has ${manifest.uncommitted} uncommitted change(s); the arms hold them, and the commit in the records does not`);
  return manifest;
}

/** One lane at a time on one folder: two would run the same runs and each count only its own money. */
function lock(out) {
  const file = path.join(out, "lane.lock");
  fs.mkdirSync(out, { recursive: true });
  const holder = Number(fs.existsSync(file) && fs.readFileSync(file, "utf8"));
  if (holder) {
    let alive = true;
    try { process.kill(holder, 0); } catch (e) { alive = e.code === "EPERM"; }
    if (alive && holder !== process.pid) throw new Error(`process ${holder} is already running this lane; if it is not, delete ${file}`);
    fs.rmSync(file);
  }
  fs.writeFileSync(file, String(process.pid), { flag: "wx" });
  return () => fs.rmSync(file, { force: true });
}

async function supply(tasks, out, opts) {
  for (const task of tasks) for (const f of task.supplied) {
    const file = path.join(out, "supplied", task.id, f.path), generator = path.join(task.dir, f.generator);
    if (fs.existsSync(file)) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (task.tool === "plasticity") await makeStartStep(opts["plasticity-url"], generator, file);
    else execFileSync(process.execPath, [generator, file]);
  }
}

/** The whole command. Returns the exit code: 0 all asked for is done, 1 something is left or broken, 2 usage. */
export async function main(argv, { say = (line) => console.log(line), taskWait } = {}) {
  let release = () => {};
  const stopper = new AbortController(), interrupt = () => stopper.abort();
  try {
    const { values: opts, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
    if (opts.help) { say(USAGE); return 0; }
    if (positionals.length > 1 || (positionals[0] && positionals[0] !== "grade")) throw new Error(`unexpected '${positionals.join(" ")}'`);
    if (!opts.out && !opts["dry-run"]) throw new Error("--out is needed: a folder outside this repo that keeps the results");
    if (positionals[0] === "grade") { release = lock(path.resolve(opts.out)); return await gradeAll(opts, say); }

    positive(opts, "runs", "run-usd", "cap-factor", "parallel");
    if (opts.smoke && opts.pilot) throw new Error("--smoke or --pilot, not both");
    if (!ARMS.includes(opts.arm)) throw new Error(`--arm is one of ${ARMS.join(", ")}`);
    if (opts.arm !== "C" && !opts.smoke && !opts.pilot) throw new Error("--arm goes with --pilot or --smoke: the full schedule runs every arm");
    const all = readTasks(), plan = planOf(opts, all), wanted = opts.only?.split(","), ids = new Set(plan.schedule.flatMap((r) => [r.task, r.tool]));
    for (const w of wanted ?? []) if (!ids.has(w)) throw new Error(`--only ${w}: the schedule has ${[...ids].join(", ")}`);
    const asked = plan.schedule.filter((r) => !wanted || wanted.includes(r.task) || wanted.includes(r.tool));
    if (opts["dry-run"]) { dryRun(plan, asked, opts, say); return 0; }

    if (!opts["max-usd"]) throw new Error("--max-usd is needed: this spends the login's quota");
    positive(opts, "max-usd");
    const out = path.resolve(opts.out), inRepo = path.relative(REPO, out);
    if (!inRepo.startsWith("..") && !path.isAbsolute(inRepo)) throw new Error(`--out ${out} is inside this repo; keep the results outside it`);
    const solid = asked.some((r) => r.tool === "plasticity");
    if (solid && !opts["plasticity-document-is-disposable"]) throw new Error("some of these runs work in the document that is open in Plasticity and undo it afterwards. Open a new, untitled document and pass --plasticity-document-is-disposable, or leave them out with --only blender");
    const blender = opts.blender ?? process.env.PL_BLENDER;
    if (!blender || !fs.existsSync(blender)) throw new Error("name Blender's program with --blender or PL_BLENDER");
    const claude = claudeCommand(opts.claude);

    release = lock(out);
    const manifest = openManifest(out, plan, say);
    const todo = asked.filter((r) => { const state = maybeJson(recordFile(out, r.key))?.state; return state !== "done" && (state !== "failed" || opts["retry-failed"]); });
    if (!todo.length) { say("nothing is left to run"); return 0; }
    // Before any money is spent: the document is one the lane may use, and the supplied files can be made.
    if (solid && todo.some((r) => r.tool === "plasticity")) await claimDocument(opts["plasticity-url"], taskWait);
    await supply(all.filter((t) => todo.some((r) => r.task === t.id)), out, opts);

    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
    const claudeVersion = execFileSync(claude[0], [...claude.slice(1), "--version"], { encoding: "utf8", env: childEnv({ blender, temp: os.tmpdir() }) }).trim().split(" ")[0];
    const lane = { out, opts, plan, manifest, blender, claude, claudeVersion, say, taskWait, signal: stopper.signal, tasks: new Map(all.map((t) => [t.id, t])) };
    const { stopped, spent } = await runLane(lane, [...todo]);
    const states = asked.map((r) => maybeJson(recordFile(out, r.key))?.state ?? "not run"), n = (s) => states.filter((x) => x === s).length;
    say(`${n("done")} of ${asked.length} finished, ${n("failed")} could not be launched, ${asked.length - n("done") - n("failed")} left; $${spent.toFixed(2)} spent${stopped ? `. Stopped: ${stopped}. The same command goes on from here` : ""}`);
    return n("done") === asked.length ? 0 : 1;
  } catch (e) {
    say(`error: ${e.message}`);
    return e instanceof DocumentError || e instanceof AppError ? 1 : 2;
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
    release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync.native(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
