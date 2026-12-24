// profiles: what each target is held to, and where every number comes from.
import { emit, MdlError, parseArgs } from "../lib/core/args.mjs";
import { CHECKS } from "../lib/core/catalogue.mjs";
import { loadProfile, profileNames, PROPOSED } from "../lib/core/profile.mjs";

const HELP = `usage: mdl.mjs profiles [name] [--checks] [--json]

The profiles, or one of them with each limit and its source. A proposed limit warns and never fails.
  --checks               every check there is, whether or not a profile uses it`;

const said = (v) => (Array.isArray(v) ? v.join(" to ") : String(v));

export function run(argv) {
  const opts = parseArgs(argv, { checks: { type: "bool" }, json: { type: "bool" } });
  if (opts.help) { emit(null, false, HELP); return 0; }
  if (opts._.length > 1) throw new MdlError(`one profile at a time, got ${opts._.join(", ")}`);
  if (opts.checks) {
    emit({ schema: 1, checks: Object.entries(CHECKS).map(([id, c]) => ({ id, ...c })) }, opts.json,
      Object.entries(CHECKS).map(([id, c]) => `${id.padEnd(24)} ${c.what}${c.unit ? ` (${c.unit})` : ""}${c.brief ? `; set by the brief's '${c.brief}'` : ""}`).join("\n"));
    return 0;
  }
  const list = (opts._.length ? opts._ : profileNames()).map((n) => loadProfile(n));
  emit({ schema: 1, profiles: list }, opts.json, opts._.length
    ? [`${list[0].name}: ${list[0].title}`, `an STL or OBJ is taken as ${list[0].unit}, up ${list[0].up}; required: ${list[0].required.join(", ")}`,
      ...Object.entries(list[0].limits).flatMap(([id, s]) => [`${id.padEnd(24)} ${said(s.limit)} ${CHECKS[id].unit}${s.warn === undefined ? "" : ` (warns past ${s.warn})`}  ${s.source === PROPOSED ? "proposed, warns only" : `${s.level === "warn" ? "warns only, " : ""}${s.source}`}`,
        ...Object.entries(s.with ?? {}).map(([k, w]) => `  ${k.padEnd(22)} ${said(w.value)}  ${w.source}`)])].join("\n")
    : list.map((p) => `${p.name.padEnd(8)} ${p.title}`).join("\n"));
  return 0;
}
