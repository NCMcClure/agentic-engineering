// The CLI's plumbing: the error every command exits 2 on, a flag parser, and
// the one place output is printed. A flag's spec is also what an adapter
// declares its own flags with, so the parser is shared by both.

/** A usage or environment error: the CLI prints the message and exits with `code` (2 unless said). */
export class MdlError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.name = "MdlError";
    this.code = code;
  }
}

export const camel = (name) => name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
export const FLAG_TYPES = ["bool", "string", "int", "float"];

function convert(name, type, raw) {
  if (type === "string") return raw;
  const v = raw.trim() === "" ? NaN : Number(raw);
  if (type === "int" && !Number.isSafeInteger(v)) throw new MdlError(`--${name} wants a whole number, got '${raw}'`);
  if (!Number.isFinite(v)) throw new MdlError(`--${name} wants a number, got '${raw}'`);
  return v;
}

/**
 * Parse argv against { name: { type: "bool"|"string"|"int"|"float", multi?, default? } }. Takes `--name value` and
 * `--name=value`; `--` ends the flags. Returns the options under camelCase keys with every positional word in `_`,
 * or `{ help: true, _ }` when `--help` or `-h` was given.
 */
export function parseArgs(argv, flags) {
  const opts = { _: [] };
  for (const [name, spec] of Object.entries(flags)) {
    opts[camel(name)] = spec.multi ? [...(spec.default ?? [])] : spec.default ?? (spec.type === "bool" ? false : undefined);
  }
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === "--") { opts._.push(...argv.slice(i + 1)); break; }
    if (word === "--help" || word === "-h") return { help: true, _: opts._ };
    if (!word.startsWith("--")) { opts._.push(word); continue; }
    const eq = word.indexOf("=");
    const name = eq === -1 ? word.slice(2) : word.slice(2, eq);
    if (!Object.hasOwn(flags, name)) throw new MdlError(`unknown option --${name} (see --help)`);
    const spec = flags[name];
    let value;
    if (spec.type === "bool") {
      if (eq !== -1) throw new MdlError(`--${name} takes no value`);
      value = true;
    } else {
      if (eq === -1 && i + 1 >= argv.length) throw new MdlError(`--${name} needs a value`);
      value = convert(name, spec.type, eq === -1 ? argv[++i] : word.slice(eq + 1));
    }
    if (spec.multi) opts[camel(name)].push(value);
    else opts[camel(name)] = value;
  }
  return opts;
}

/** Print one JSON document (--json) or the human text. */
export function emit(doc, asJson, text) {
  if (asJson) process.stdout.write(JSON.stringify(doc, null, 2) + "\n");
  else if (text) process.stdout.write(text + "\n");
}
