// The render guard's rules. hooks/guard.mjs reads the payload and imports this
// when the project has a perceptual config, and also, with `builtinOnly`, when
// it has none and the command names a camera render: then only the camera
// rule runs, against the default free budget, and nothing is logged.
//
//   budget    a command matching config.budget.match that renders more than
//             config.budget.free shots needs PL_RUN="verify: ..." or "full: ..."
//             in its text; allowed large runs are appended to runs/budget.log.
//             `pl.mjs camera render` is a render whatever the config says, and
//             with no config at all (CAMERA_RENDER, unioned with budget.match):
//             each call is one shot, and the calls of one command line are added
//             up. A script path held in a variable set on the same line
//             (`PL=/x/pl.mjs; node "$PL" camera render`) is read through the
//             variable. A loop on the line (for, while, until, foreach, xargs,
//             parallel) makes it more than one render with no count, which is
//             refused without PL_RUN like any large run. `--print-job` never
//             renders; `--collect` never renders with `--tool unreal`, the one
//             tool it exists for. `pl.mjs cut` and `pl.mjs study` are never
//             counted: they cut or read footage that exists
//   baseline  `pl.mjs baseline update` needs --source and a selection
//
// The command is read through the plugin's lib/shell-words.mjs, the way a
// shell reads it: a quoted string, a here-document and a here-string never pass for a command,
// and the line inside `bash -c "..."` or `powershell -Command "..."` is read as
// the commands it runs. A command behind the agent-works lock wrapper
// (`aw lock run <resource> ... -- <command>`, `aw lease ... -- <command>`,
// nested or not) is judged as the command it runs, so a wrapped render is still
// counted and the wrapper is never what gets refused.
//
// A coordination aid, not a security boundary: the rules read command text. A
// render command quoted as an argument of some other program still matches,
// shots that do not exist yet are not counted, and a render hidden in a script,
// in $(...), behind `find -exec`, or in a variable set on an earlier line is
// not seen. The budget is per command line: one camera render per tool call,
// however many calls, is never challenged here. The video route caps that in
// words (three previews a round, then look).
import fs from "node:fs";
import path from "node:path";
import { assignments, baseName, commandWords, expand, psAssignment, splitCommand, textOf, unwrap } from "../../../../lib/shell-words.mjs";
import { allShots, loadConfig, loadGroups, matchGlobs, runsDir } from "./project.mjs";

/** Commands that only read or move about: their arguments may quote anything. */
export const READERS = new Set(["git", "gh", "glab", "grep", "rg", "cat", "echo", "printf", "ls", "sed", "head", "tail",
  "find", "wc", "awk", "less", "more", "cd", "pushd", "popd", "which", "command", "type", "diff", "jq", "findstr", "dir",
  "get-content", "gc", "select-string", "sls", "write-output", "write-host", "set-location", "get-childitem", "test-path"]);

const AW_NAMES = ["aw", "aw.cmd", "aw.mjs", "aw.js", "aw.py"];
const plain = (args) => args.filter((w) => w !== "--json");
/** The agent-works wrappers that run a command: `aw lock run <resource> ... --` and `aw lease <resource> ... --`. */
export const LOCK_WRAPPER = Object.freeze({
  names: AW_NAMES,
  wraps: (args) => plain(args).slice(0, 2).join(" ") === "lock run" || plain(args)[0] === "lease",
});

// a flag that means nothing is rendered and no application starts, in either shell's spelling
const NOTHING_RENDERED = /^--?(?:dry-?run|list|skip-?render|help|whatif)$/i;
// a camera render that only writes its job
const CAMERA_PRINTS_JOB = /^--?print-?job$/i;
// A loop's body runs a number of times the text does not give. A shell loop opens with one of these and runs
// until its `done` (in PowerShell, to the end of the line, since its braces are not tracked) ...
const LOOP_OPENS = new Set(["for", "while", "until"]);
// ... and these loop over the one command they are written in front of, or around
const LOOP_HERE = new Set(["foreach", "foreach-object", "%", "xargs", "parallel"]);
// flags whose value is never a shot name: pl.mjs iterate's, then camera's, cut's and study's
const VALUE_FLAGS = ["source", "run", "edge-tolerance", "repeat", "out", "dir",
  "data", "root", "as", "params", "fps", "subject", "t", "tool", "blend", "scene", "camera", "frame-start", "uproject", "sequence",
  "map", "binding", "tick-resolution", "move", "shot", "quality", "size", "engine", "samples", "device", "job-dir", "timeout",
  "codec", "mute", "film", "for", "max-width", "rate", "segment", "hfov", "focal", "sensor", "subject-distance", "every", "name"];

/** A camera render, counted in every project: a project's own budget.match is added to this, never put in its place. */
export const CAMERA_RENDER = String.raw`pl\.mjs["']?\s+camera\s+render\b`;
/** Commands that never render: the cut assembles footage that exists, and a study reads a clip. */
const NEVER_COUNTED = String.raw`pl\.mjs["']?\s+(?:cut|study)\b`;

export const QUOTED_NOTE = "(A coordination aid, not a security boundary: the rule reads the command text. "
  + "If this was only text quoted inside another command, a message or a note, put that text in a file and pass the file.)";

// ---- command text ---------------------------------------------------------------------

const isReader = (words) => READERS.has(baseName(words[0] ?? ""));
const NOTHING = Object.freeze({ commands: [], inner: [] });
const MAX_NESTING = 20; // wrappers inside shell lines inside wrappers read before the rest is left alone
// what may stand in front of a script that is the real program: `node aw.mjs`, `uv run --no-project aw.py`
const RUNNERS = /^(?:node|python3?|py|uv|run|npx|bunx?)$/;
/** Whether the program these words start is the agent-works CLI, directly or through an interpreter. */
function isAw(words) {
  const program = words.find((w) => !w.startsWith("-") && !RUNNERS.test(baseName(w)));
  return program !== undefined && AW_NAMES.includes(baseName(program));
}

/**
 * The commands one segment of a command line really runs, as word lists without
 * their `VAR=value` prefixes: the segment itself, or what the lock wrapper runs.
 * A reader, a bare assignment, and any other use of `aw` run nothing that renders.
 * @param {readonly string[]} segment  One segment's words, as `splitCommand` gives them.
 * @returns {{commands: string[][], inner: string[][]}}  `inner` keeps the wrapped segments' leading words, for `assignments`.
 */
export function commandsOf(segment, depth = 0) {
  const words = commandWords(segment);
  if (!words.length || psAssignment(words) || isReader(words)) return NOTHING;
  const { wrappers, segments } = unwrap(words, LOCK_WRAPPER);
  // any other `aw` command (a note, a status, a lock taken or given back) renders nothing
  if (!wrappers.length) return isAw(words) ? NOTHING : { commands: [words], inner: [] };
  // what the wrapper runs may itself be a shell line or another wrapper: read it the same way
  const inner = expand(segments);
  if (depth >= MAX_NESTING) return { commands: [], inner };
  const read = inner.map((s) => commandsOf(s, depth + 1));
  return { commands: read.flatMap((r) => r.commands), inner: [...inner, ...read.flatMap((r) => r.inner)] };
}

/** Whether a camera render call renders nothing: it only prints its job, or it collects an Unreal render started elsewhere. */
function cameraRendersNothing(words) {
  if (words.some((w) => CAMERA_PRINTS_JOB.test(w))) return true;
  // Blender never reads --collect, so there the flag stops no render
  return hasFlag(words, "collect") && flagValue(words, "tool").toLowerCase() === "unreal";
}

/**
 * The plain variables a command line sets in its own text, beside the ones `assignments` reads: bash's
 * `X=v`, `export X=v`, and PowerShell's `$x = "v"`. Only a value written out is kept; one made of another
 * variable or a `$(...)` is not guessed at.
 */
function lineVariables(segments, inner) {
  const vars = new Map(assignments([...segments, ...inner]));
  for (const words of [...segments, ...inner]) {
    if (words.length === 3 && /^\$[A-Za-z_]\w*$/.test(words[0]) && words[1] === "=") vars.set(words[0].slice(1), words[2]);
  }
  for (const [name, value] of vars) if (/[$`]/.test(value)) vars.delete(name);
  return vars;
}

/** Words with `$NAME` and `${NAME}` replaced by what the line set them to; a variable the line never set stays as written. */
const substituted = (words, vars) => (vars.size ? words.map((w) => w.replace(/\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g, (all, a, b) => vars.get(a ?? b) ?? all)) : words);

const matches = (patterns, text) => (Array.isArray(patterns) ? patterns : []).some((p) => {
  try { return new RegExp(p).test(text); } catch { return false; } // a broken pattern in the config must block nothing
});

/** `--name V`, `--name=V`, or PowerShell's `-Name V` (case ignored); "" when the flag is absent. */
export function flagValue(words, name) {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.startsWith("-")) continue;
    const low = w.toLowerCase().replace(/^-+/, "");
    if (low === name && i + 1 < words.length) return words[i + 1];
    if (low.startsWith(name + "=")) return w.slice(w.indexOf("=") + 1);
  }
  return "";
}

export const hasFlag = (words, ...names) => words.some((w) => w.startsWith("-") && names.includes(w.toLowerCase().replace(/^-+/, "").split("=")[0]));

// ---- the rules -------------------------------------------------------------------------

const isGlob = (s) => /[*?[]/.test(s);

/** [count, how it was asked] for the shots a render names, or [null, ""] when the text does not say. */
export function countShots(words, root, config) {
  const have = allShots(root, config);
  const group = flagValue(words, "group"), match = flagValue(words, "match"), listed = flagValue(words, "shots");
  const values = new Set([group, match, listed, ...VALUE_FLAGS.map((f) => flagValue(words, f))].filter(Boolean));
  let picked, how;
  if (group) {
    const groups = loadGroups(root);
    if (!Object.hasOwn(groups, group) || !Array.isArray(groups[group])) return [null, ""];
    picked = matchGlobs(have, groups[group]);
    how = `--group ${group}`;
  } else if (hasFlag(words, "all")) {
    picked = [...have];
    how = "--all";
  } else {
    const known = new Set(have);
    const names = [...(listed ? [listed] : []), ...words.filter((w) => !w.startsWith("-") && !values.has(w))].flatMap((w) => w.split(",")).filter(Boolean);
    picked = names.flatMap((n) => (known.has(n) ? [n] : isGlob(n) ? matchGlobs(have, [n]) : []));
    how = "named";
    if (!picked.length) {
      if (!match) return [null, ""];
      picked = [...have]; // --match alone: a glob over every shot
      how = "";
    }
  }
  if (match) { picked = matchGlobs(picked, [match]); how = `${how} --match ${match}`.trim(); }
  return [new Set(picked).size, how];
}

/** What a `pl.mjs baseline update` command is missing, or null when it is targeted (or is not one). */
export function baselineUpdateProblem(words) {
  const at = words.findIndex((w) => baseName(w) === "pl.mjs");
  if (at === -1 || words[at + 1] !== "baseline" || words[at + 2] !== "update") return null;
  const rest = words.slice(at + 3);
  const takesValue = new Set(["--source", "--run", "--dir", "--match", "--note"]);
  const positional = rest.filter((w, i) => !w.startsWith("-") && (i === 0 || !takesValue.has(rest[i - 1])));
  const missing = [];
  if (!hasFlag(rest, "source")) missing.push("--source <one candidate>");
  if (!positional.length && !hasFlag(rest, "group", "shots", "all-shots-of-run")) {
    missing.push("a selection (shot names, --shots a,b, --group NAME, or --all-shots-of-run said explicitly)");
  }
  return missing.length ? missing : null;
}

function budgetMessage(n, how, free, reason) {
  const said = reason ? ` (PL_RUN is "${reason}": it must start with "verify:" or "full:" and say why)` : "";
  const head = n === null
    ? `perceptual-loop budget: this command renders an unknown number of shots (${how}); a run whose size the text does not give needs its reason in the command${said}.\n`
    : `perceptual-loop budget: this command renders ${n} shots (${how}); more than ${free} needs its reason in the command${said}.\n`;
  return head
    + "Run the smallest set that answers the question:\n"
    + `  - every iteration: 1-${free} shots that show the thing you changed, by name\n`
    + "  - once, when the change already works: one group (--group smoke, or a topical one)\n"
    + "  - once, when the work is finished: the full suite\n"
    + "See what a selection means without rendering: add --dry-run to the same command.\n"
    + "A larger run states its reason where the owner sees it:\n"
    + '  bash:        PL_RUN="verify: <what already works, what this run checks>" <command>\n'
    + '  PowerShell:  $env:PL_RUN = "verify: <...>"; <command>\n'
    + '  whole suite: PL_RUN="full: <what is finished>"\n' + QUOTED_NOTE;
}

function baselineMessage(missing) {
  return "perceptual-loop: `pl.mjs baseline update` is always targeted, so it never rewrites what it was not asked about. "
    + `Missing: ${missing.join("; ")}.\n`
    + "  pl.mjs baseline update --source <candidate> --run <run> <shot> <shot>     the shots you changed and looked at\n"
    + "  pl.mjs baseline update --source <candidate> --run <run> --group <name>    a group, after its gate was read\n"
    + "Update from a run whose pictures you opened; `pl.mjs baseline check` first says what moved.\n" + QUOTED_NOTE;
}

/**
 * The reason to deny this shell command in the project at `root`, or null to let it run. `builtinOnly` is for a
 * project with no perceptual config: only camera renders are counted, against the default free budget; the
 * project's own render pattern and the baseline rule, which both need a config to mean anything, are left out.
 */
export function decide(command, root, { log = true, builtinOnly = false } = {}) {
  const config = loadConfig(root);
  const budget = config.budget && typeof config.budget === "object" ? config.budget : {};
  const free = Number.isFinite(Number(budget.free)) ? Number(budget.free) : 3;
  const segments = splitCommand(command).map((segment) => segment.words);
  const read = segments.map(commandsOf);
  // PL_RUN counts where a shell reads it, in front of the command or of the one a wrapper runs, never inside what a reader quotes
  const inner = read.flatMap((r) => r.inner);
  const reason = (assignments([...segments, ...inner]).get("PL_RUN") ?? "").trim();
  const reasonOk = /^(verify|full):\s*\S/.test(reason);
  const vars = lineVariables(segments, inner);

  const large = []; // allowed large runs, logged only when nothing denies the command
  const cameras = []; // the camera renders of the whole line, one shot each
  let depth = 0, looped = false; // inside a shell loop's body; and whether any camera render sits in one
  for (const written of read.flatMap((r) => r.commands)) {
    const first = baseName(written[0] ?? "");
    if (LOOP_OPENS.has(first)) depth++;
    else if (first === "done") depth = Math.max(0, depth - 1);
    const inLoop = depth > 0 || LOOP_HERE.has(first);
    const words = substituted(written, vars);
    const missing = builtinOnly ? null : baselineUpdateProblem(words);
    if (missing) return baselineMessage(missing);
    if (words.some((w) => NOTHING_RENDERED.test(w))) continue;
    const text = textOf(words);
    if (matches([NEVER_COUNTED], text)) continue;
    if (matches([CAMERA_RENDER], text)) {
      if (!cameraRendersNothing(words)) { cameras.push(text); looped ||= inLoop; }
      continue;
    }
    if (builtinOnly || !matches(budget.match, text)) continue;
    const [n, how] = countShots(words, root, config);
    if (n !== null && n > free) {
      if (!reasonOk) return budgetMessage(n, how, free, reason);
      large.push([n, text]);
    } else if (n === null && reasonOk) large.push(["?", text]);
  }
  if (looped) {
    // one call in a loop's body is as many renders as the loop runs, which the text does not say
    if (!reasonOk) return budgetMessage(null, "a loop around camera render, so the count is not known", free, reason);
    large.push(["?", cameras.join(" ; ")]);
  } else if (cameras.length > free) {
    if (!reasonOk) return budgetMessage(cameras.length, `${cameras.length} camera render calls, one shot each`, free, reason);
    large.push([cameras.length, cameras.join(" ; ")]);
  }

  if (large.length && log) {
    try {
      const file = path.join(runsDir(root), "budget.log");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const when = new Date().toISOString().replace(/\.\d+Z$/, "Z");
      const cut = reason.indexOf(":");
      const kind = reason.slice(0, cut), why = reason.slice(cut + 1).split(/\s+/).filter(Boolean).join(" ");
      fs.appendFileSync(file, large.map(([n, text]) => [when, kind, String(n), why, text.split(/\s+/).join(" ").slice(0, 160)].join("\t") + "\n").join(""));
    } catch { /* a log that cannot be written must not block the run */ }
  }
  return null;
}
