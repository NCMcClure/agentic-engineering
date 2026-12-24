// export: write the tool's document to a file, in a stated unit and axis, and
// check what was written, not what was meant.
import { MdlError } from "../lib/core/args.mjs";
import { CHECKING, CHECKING_HELP, COMMON_HELP, runVerb } from "../lib/core/verb.mjs";
import { noWords } from "./words.mjs";

const HELP = `usage: mdl.mjs export <tool> --out DIR [--format NAME] [options]

  --out DIR              where the file goes, and export.result.json, written last
  --format NAME          one of the tool's formats (default: its first)
  --name NAME            the file's name without an extension (default: model)
${CHECKING_HELP}
${COMMON_HELP}`;

export const run = (argv, deps) => runVerb("export", argv, {
  help: HELP, needsOut: true, flags: { ...CHECKING, format: { type: "string" }, name: { type: "string", default: "model" } },
  context(opts, v) {
    noWords(opts);
    const format = opts.format ?? v.formats[0];
    if (!v.formats.includes(format)) throw new MdlError(`it does not write '${format}'; it writes ${v.formats.join(", ")}`);
    if (!/^[\w][\w .-]*$/.test(opts.name)) throw new MdlError(`--name '${opts.name}' must be a plain file name`);
    return { format, name: opts.name };
  },
}, deps);
