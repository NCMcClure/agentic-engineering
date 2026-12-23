// One headless session: its command line, its environment, the process, and
// what its ending means. Every flag is the same in every arm but the plugin
// folder's path, which says nothing about the arm.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { AREA_PLUGIN } from "../../../lib.mjs";

/** Files and a shell, and the tool a skill is reached through. No web, no subagents, and nothing that asks a person. */
export const TOOLS = ["Bash", "Read", "Write", "Edit", "Glob", "Grep", "Skill"];
const MCP = "plasticity";

/** The arguments of one session. The prompt goes in on stdin: several of these flags take a list and would swallow it. */
export function argsOf({ pluginDir, sessionId, model, effort, turns, usd, tool, plasticityUrl }) {
  return ["-p", "--output-format", "stream-json", "--verbose", "--session-id", sessionId,
    "--model", model, "--effort", effort, "--max-turns", String(turns), "--max-budget-usd", String(usd),
    // The person's own settings, CLAUDE.md, plugins and servers stay out; the one plugin is the arm's copy.
    "--setting-sources", "project", "--plugin-dir", pluginDir, "--no-chrome", "--strict-mcp-config",
    ...(tool === "plasticity" ? ["--mcp-config", JSON.stringify({ mcpServers: { [MCP]: { type: "http", url: plasticityUrl, timeout: 600_000 } } })] : []),
    "--tools", TOOLS.join(","), "--allowedTools", ...TOOLS, ...(tool === "plasticity" ? [`mcp__${MCP}`] : []),
    // The plugin's board tools come with no MCP config, so they are denied by name.
    "--disallowedTools", `mcp__${AREA_PLUGIN}`,
    // Nobody can answer: what is not allowed above is refused, never asked.
    "--permission-mode", "dontAsk", "--permission-prompts", "none"];
}

const WINDOWS = ["SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "USERPROFILE", "USERNAME", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
  "CommonProgramFiles", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "CLAUDE_CODE_GIT_BASH_PATH"];
const KEPT = ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "LANG", "TERM", "CLAUDE_CONFIG_DIR", ...WINDOWS];

/**
 * The login's environment and never this process's: a lane started from inside Claude Code carries that host's
 * variables, which change a child's tools and endpoint. `temp` is the run's own, so that one session finds nothing of
 * another's there. Windows gives variables in any letter case, so they are matched without it.
 */
export function childEnv({ blender, temp }, env = process.env) {
  const have = new Map(Object.keys(env).map((k) => [k.toLowerCase(), k]));
  const kept = Object.fromEntries(KEPT.map((k) => have.get(k.toLowerCase())).filter((k) => k && env[k]).map((k) => [k, env[k]]));
  return {
    ...kept, TMPDIR: temp, TEMP: temp, TMP: temp, PL_BLENDER: blender,
    // The app's tools are in the first request in every arm, and not behind a search one arm may think of and another not.
    ENABLE_TOOL_SEARCH: "false", MCP_TOOL_TIMEOUT: "600000",
    // Nothing learned in one run may reach the next, and the version may not change halfway.
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", DISABLE_AUTOUPDATER: "1",
  };
}

/** How to start a program: itself, or Node for a .mjs stand-in. */
export const commandOf = (file) => (/\.m?js$/.test(file) ? [process.execPath, path.resolve(file)] : [file]);

/** What to start for `claude`. A shell is never used, so no argument is read twice. */
export function claudeCommand(named, env = process.env) {
  if (named) {
    if (/\.(cmd|bat|ps1)$/i.test(named)) throw new Error(`${named} needs a shell; name the program it starts (claude.exe)`);
    if (!fs.existsSync(named)) throw new Error(`there is no ${named}`);
    return commandOf(path.resolve(named));
  }
  const file = process.platform === "win32" ? "claude.exe" : "claude", search = env.PATH ?? env.Path ?? "";
  const found = search.split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, file)).find((f) => fs.existsSync(f));
  if (!found) throw new Error(`${file} is not on PATH; name it with --claude`);
  return [found];
}

/** End a process and everything it started: a Blender left running would hold the machine and the run's files. */
export function killTree(child) {
  if (child.pid === undefined) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
}

/**
 * Why this session cannot count, read from its first event, or null. A run without the app's tools, with a stranger's,
 * or on another model measures something else, so it is ended before it has spent anything.
 */
export function setupProblem(init, { model, tool, arm }) {
  const tools = init.tools ?? [], servers = init.mcp_servers ?? [];
  if (init.model && !init.model.startsWith(model)) return `the session runs on ${init.model}, not ${model}`;
  if (Array.isArray(init.plugins) && !init.plugins.some((p) => p.name === AREA_PLUGIN)) return "the plugin did not load";
  const missing = TOOLS.filter((t) => init.tools && !tools.includes(t));
  if (missing.length) return `the session has no ${missing.join(", ")}`;
  const foreign = tools.filter((t) => t.startsWith("mcp__") && !t.startsWith(`mcp__${MCP}__`));
  if (foreign.length) return `the session was given other tools: ${foreign.slice(0, 3).join(", ")}`;
  if (tool === "plasticity") {
    const server = servers.find((s) => s.name === MCP);
    if (!server || ["failed", "needs-auth", "disabled"].includes(server.status)) return `Plasticity's server did not connect (${server?.status ?? "not listed"})`;
  }
  if (arm === "A" && (init.skills ?? []).some((s) => /:modeling$/.test(s))) return "arm A was given the modeling area";
  return null;
}

/** Start one session and see it to its end. Never throws; `spoiled` says it was ended by `setupProblem`. */
export function runSession({ command, args, cwd, env, prompt, timeoutMs, streamFile, check = () => null, signal }) {
  return new Promise((resolve) => {
    const started = Date.now(), out = { init: null, result: null, stderr: "", timedOut: false, stopped: false, spoiled: null };
    const stream = fs.createWriteStream(streamFile);
    const child = spawn(command[0], [...command.slice(1), ...args], { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" });
    let done = false, grace = null;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener("abort", stop);
      child.stdout.destroy();
      child.stderr.destroy();
      stream.end(() => resolve({ ...out, code, wallMs: Date.now() - started }));
    };
    const stop = () => { out.stopped = true; killTree(child); };
    const timer = setTimeout(() => { out.timedOut = true; killTree(child); }, timeoutMs);
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop);
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      stream.write(`${line}\n`);
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event.type === "result") out.result = event;
      if (event.type === "system" && event.subtype === "init" && !out.init) {
        out.init = event;
        out.spoiled = check(event);
        if (out.spoiled) killTree(child);
      }
    });
    child.stderr.on("data", (d) => { out.stderr = (out.stderr + d).slice(-8000); });
    child.stdin.on("error", () => { /* the child went first; its end says why */ });
    child.on("error", (e) => { out.stderr += e.message; finish(null); });
    child.on("close", finish);
    // Something the session left in the background can hold the pipes open long after the session itself has gone.
    child.on("exit", (code) => { grace = setTimeout(() => finish(code), 5000); });
    child.stdin.end(prompt);
  });
}

const BLOCKED = /usage limit|rate.?limit|\b429\b|hit your (?:\w+ )?limit|limit reached|credit balance|out of (?:extra )?usage|invalid api key|authentication|unauthori[sz]ed|\b401\b|\b403\b|not logged in|\/login|oauth|token (?:has )?expired|billing/i;
/** The same news given as an ordinary answer: only when that is all the session said. */
const BLOCKED_ANSWER = /^(?:you've hit your|claude (?:ai )?usage limit|credit balance|invalid api key|not logged in|please run \/login|failed to authenticate)/i;
const CAPS = { error_max_turns: "turn cap", error_max_budget_usd: "dollar cap" };

/**
 * What an ending means: `state` is "done" (score what it left), "failed" (the launch, not the model: try again),
 * "blocked" (the login has no more to give: stop the lane) or "stopped" (the runner was). Reaching a cap is a result.
 */
export function judge({ result, stderr, timedOut, stopped, spoiled, code }) {
  if (stopped) return { state: "stopped", exit: "stopped" };
  if (spoiled) return { state: "failed", exit: spoiled };
  if (timedOut) return { state: "done", exit: "time cap" };
  const said = String(result?.result ?? result?.errors?.join("; ") ?? "");
  if (!result) return BLOCKED.test(stderr) ? { state: "blocked", exit: stderr.trim().slice(-300) } : { state: "failed", exit: `no result (exit ${code}): ${stderr.trim().slice(-300) || "nothing on stderr"}` };
  if (CAPS[result.subtype]) return { state: "done", exit: CAPS[result.subtype] };
  if (result.is_error) return { state: BLOCKED.test(`${said} ${stderr}`) ? "blocked" : "failed", exit: `${result.subtype}: ${said.slice(0, 300)}` };
  if (BLOCKED_ANSWER.test(said.trim()) && (result.num_turns ?? 0) <= 1) return { state: "blocked", exit: said.slice(0, 300) };
  return { state: "done", exit: "finished" };
}

/** The tool calls and tool answers in a stream, in order: `{ call }` with the tool's input as JSON, or `{ answer }` as plain text. */
export function toolTraffic(text) {
  const out = [];
  for (const line of text.split("\n")) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (!["assistant", "user"].includes(event.type) || !Array.isArray(event.message?.content)) continue;
    for (const c of event.message.content) {
      if (c.type === "tool_use") out.push({ call: JSON.stringify(c.input) });
      if (c.type === "tool_result") out.push({ answer: typeof c.content === "string" ? c.content : (c.content ?? []).map((p) => p.text ?? "").join("\n") });
    }
  }
  return out;
}

/**
 * What the session told the person: the text of every message that called no tool, in order, or null. The last one alone
 * is not enough: a hook can hold a session at its end for one more word, and the claim that the work is right is in the
 * message before.
 */
export function closingWords(text) {
  const messages = new Map();
  for (const line of text.split("\n")) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type !== "assistant" || event.parent_tool_use_id || !Array.isArray(event.message?.content)) continue;
    const m = messages.get(event.message.id) ?? { said: [], called: false };
    for (const c of event.message.content) { if (c.type === "text") m.said.push(c.text); if (c.type === "tool_use") m.called = true; }
    messages.set(event.message.id, m);
  }
  return [...messages.values()].filter((m) => !m.called && m.said.length).map((m) => m.said.join("\n")).join("\n\n") || null;
}

/** One spelling for a path however it was written: a backslash escaped or not, and Git Bash's /e/ for E:. */
const spelled = (text) => text.replace(/\\+(?= )/g, "").replace(/[\\/]+/g, "/").toLowerCase().replace(/(^|[^a-z0-9])([a-z]):\//g, "$1/$2/");

/** Signs that a session saw what it must not: this lane, another copy of the plugin, or, in arm A, the area itself. A person looks at each. */
export function contamination(text, { arm, places }) {
  const signs = [["the hidden checks", /hidden\.json/], ["a task's generator", /make-start\./], ["this lane", /test-hooks\/live\/modeling/], ["an installed copy of a plugin", /\.claude\/plugins\/(?:cache|marketplaces)/],
    ...(arm === "A" ? [["the modeling area", /mdl\.mjs|skills\/modeling/]] : [])];
  const traffic = toolTraffic(text).map((t) => spelled(t.call ?? t.answer));
  return [...signs.filter(([, sign]) => traffic.some((t) => sign.test(t))).map(([name]) => name),
    ...Object.entries(places).filter(([, dir]) => traffic.some((t) => t.includes(spelled(dir)))).map(([name]) => name)];
}
