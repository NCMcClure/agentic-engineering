// probe: which modeling tools are here, and in what state. It installs and
// starts nothing.
import { ADAPTERS, loadAdapter, needVerb } from "../lib/core/adapters.mjs";
import { emit, MdlError, parseArgs } from "../lib/core/args.mjs";
import { flagHelp, ownFlags, validateReturn, VERBS } from "../lib/core/contract.mjs";

const HELP = `usage: mdl.mjs probe [tool] [--timeout SECONDS] [--json]

Which tools are here, their versions, and what each can do. With no tool, all of them.
Exit codes: 0 the tool (or at least one) is ready, 2 none is.`;

export async function run(argv, { adapters = ADAPTERS } = {}) {
  const named = argv[0] && !argv[0].startsWith("-") ? argv[0] : null, rows = [];
  // Alone, a missing adapter is the answer to the question asked; in a list it is one line of it.
  const one = named ? await loadAdapter(named, adapters) : null, flags = one?.verbs.probe.flags ?? {};
  const opts = parseArgs(argv, { timeout: { type: "float", default: 30 }, json: { type: "bool" }, ...flags });
  if (opts.help) { emit(null, false, HELP + (one && Object.keys(flags).length ? `\n\nOnly for ${one.title}:\n${flagHelp(flags)}` : "")); return 0; }
  if (opts._.length > 1) throw new MdlError(`one tool at a time, got ${opts._.join(", ")}`);
  if (!named && opts._.length) throw new MdlError("the tool comes first: mdl.mjs probe <tool> [options]");
  for (const tool of named ? [named] : Object.keys(adapters)) {
    try {
      const adapter = one ?? await loadAdapter(tool, adapters), v = needVerb(adapter, "probe"), defaults = parseArgs([], v.flags ?? {});
      const found = validateReturn("probe", await v.call({ verb: "probe", flags: named ? ownFlags(flags, opts) : ownFlags(v.flags, defaults), timeoutMs: Math.round(opts.timeout * 1000), input: null, outDir: null }), adapter.title);
      rows.push({ tool, title: adapter.title, ...found, verbs: Object.fromEntries(VERBS.map((name) => [name, adapter.verbs[name].unsupported ?? true])) });
    } catch (e) {
      if (named || !(e instanceof MdlError)) throw e;
      rows.push({ tool, title: tool, found: false, version: null, mode: null, path: null, why: e.message, notes: [], details: {}, verbs: {} });
    }
  }
  emit({ schema: 1, tools: rows }, opts.json, rows.flatMap((r) => [
    `${r.tool.padEnd(12)} ${r.found ? `ready  ${r.version ?? "version unknown"}${r.mode ? `, ${r.mode}` : ""}${r.path ? `, ${r.path}` : ""}` : `not ready: ${r.why}`}`,
    ...r.notes.map((n) => `             ${n}`), ...Object.entries(r.verbs).filter(([, can]) => can !== true).map(([name, why]) => `             no ${name}: ${why}`),
  ]).join("\n"));
  return rows.some((r) => r.found) ? 0 : 2;
}
