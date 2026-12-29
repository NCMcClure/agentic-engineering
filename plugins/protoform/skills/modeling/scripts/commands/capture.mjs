// capture: pictures of the model from named views, for eyes. It judges
// nothing: how a model looks is the design area's to settle.
import { MdlError } from "../lib/core/args.mjs";
import { DEFAULT_VIEWS, VIEWS } from "../lib/core/contract.mjs";
import { COMMON_HELP, runVerb } from "../lib/core/verb.mjs";
import { noWords } from "./words.mjs";

const HELP = `usage: mdl.mjs capture <tool> --out DIR [--views A,B,...] [--size WxH] [options]

  --out DIR              where the pictures go, and capture.result.json, written last
  --views A,B,...        ${Object.keys(VIEWS).join(", ")}
                         (default: the six obliques)
  --size WxH             in pixels (default 1024x1024)
${COMMON_HELP}`;

export const run = (argv, deps) => runVerb("capture", argv, {
  help: HELP, needsOut: true, flags: { views: { type: "string" }, size: { type: "string", default: "1024x1024" } },
  context(opts) {
    noWords(opts);
    const views = opts.views ? [...new Set(opts.views.split(",").map((s) => s.trim()).filter(Boolean))] : [...DEFAULT_VIEWS], size = /^(\d+)x(\d+)$/.exec(opts.size)?.slice(1).map(Number);
    if (!views.length) throw new MdlError("--views names no view");
    for (const v of views) if (!Object.hasOwn(VIEWS, v)) throw new MdlError(`no view '${v}'; there is ${Object.keys(VIEWS).join(", ")}`);
    if (!size || size.some((n) => n < 16 || n > 8192)) throw new MdlError(`--size wants WxH, each from 16 to 8192, got '${opts.size}'`);
    return { views, size };
  },
}, deps);
