// stats: what the tool knows about its own document and an export loses.
import { COMMON_HELP, runVerb } from "../lib/core/verb.mjs";
import { noWords } from "./words.mjs";

const HELP = `usage: mdl.mjs stats <tool> [--input FILE] [options]

Facts from the tool's own document that an exported file loses: quads, creases, modifiers, and what was not measured.
  --result FILE          also write the result to this .json file
${COMMON_HELP}`;

export const run = (argv, deps) => runVerb("stats", argv, { help: HELP, needsOut: false, flags: {}, context: noWords }, deps);
