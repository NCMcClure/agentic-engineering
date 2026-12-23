// A verb that takes no words after the tool says so, rather than ignoring one.
import { MdlError } from "../lib/core/args.mjs";

export function noWords(opts) {
  if (opts._.length) throw new MdlError(`unexpected argument '${opts._[0]}' (see --help)`);
  return {};
}
