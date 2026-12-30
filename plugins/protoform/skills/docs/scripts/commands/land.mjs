// pt land: a chosen draft becomes one of the repo's figures.
import fs from "node:fs";
import path from "node:path";
import { PtError, emit, parseArgs } from "../lib/args.mjs";
import { layout, slug } from "../lib/config.mjs";
import { findFigure } from "../lib/figures.mjs";
import { PLUGIN_ROOT, repoRoot } from "../lib/home.mjs";
import { checkModel } from "../lib/model-check.mjs";
import { drawsIn3d, hasThree, isThree, kitLacks } from "../lib/owned.mjs";
import { THREE_NOTE, installKit } from "./kit.mjs";

const HELP = `usage: node pt.mjs land <draft> --as <name> [--replace] [--repo <dir>] [--json]

Copies a draft's figure.tsx and model.json into the repo's figures folder as
<name>, and puts the kit beside them if it is not there yet. A draft is laid
out exactly as a figure is, so nothing in it is rewritten. A kit that is
already there is left as it is, since every figure draws with it: when the
plugin ships a newer one, land says so, and \`kit install\` updates it. A draft
drawn in 3D brings the kit's 3D tier with it where the kit has none (an older
kit is brought up to date then, so the two match), and says which packages it
needs where it is shown: no package is added.

  <draft>     round/draft, or the draft's folder
  --replace   write over a figure of that name (without it, landing on one is refused)

Exit codes: 0 landed, 1 the draft's model does not pass \`model check\`, 2 usage.`;

/** Is version `a` later than `b`? */
const later = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0;
const posix = (p) => p.split(path.sep).join("/");
const pascal = (name) => name.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");

export async function run(argv, deps = {}) {
  const { cwd = process.cwd(), pluginRoot = PLUGIN_ROOT } = deps;
  const opts = parseArgs(argv, { as: "string", replace: "bool", repo: "string" });
  if (opts.help) { process.stdout.write(HELP + "\n"); return 0; }
  if (opts._.length !== 1 || !opts.as) throw new PtError(HELP);
  const at = layout(repoRoot(opts.repo, { cwd }));
  const name = slug(opts.as);
  const draft = findFigure(at, opts._[0]);
  if (draft.kind !== "draft") throw new PtError(`${draft.id} is already one of the repo's figures: land takes a draft (round/draft)`);
  if (!draft.model) throw new PtError(`${draft.id} has no readable model.json`, 1);
  const { errors } = checkModel(draft.model, { repo: at.repo });
  if (errors.length) {
    emit({ ok: false, errors }, opts.json, [...errors.map((e) => `error: ${e}`), `${draft.id}: its model does not pass, so it is not landed`].join("\n"));
    return 1;
  }
  const to = path.join(at.figures, name);
  if (fs.existsSync(to) && !opts.replace) throw new PtError(`${posix(path.relative(at.repo, to))} is already there: pick another name, or pass --replace to write over it`);

  const in3d = drawsIn3d(path.join(draft.dir, "figure.tsx"));
  // Every figure in the repo draws with the one kit, so landing one does not
  // change it: only a kit, or a tier, that is missing is put there.
  const look = installKit(at.kit, pluginRoot, { dryRun: true });
  const had = look.files.some((f) => f.action !== "add");
  const brings = !had || (in3d && !hasThree(at.kit));
  const kitPlan = brings ? installKit(at.kit, pluginRoot, { three: in3d }) : look;
  fs.mkdirSync(to, { recursive: true });
  for (const file of ["figure.tsx", "model.json"]) fs.copyFileSync(path.join(draft.dir, file), path.join(to, file));

  const rel = (p) => posix(path.relative(at.repo, p));
  const arrived = brings ? kitPlan.files.filter((f) => f.action === "add") : [];
  const added = arrived.length, tier = arrived.filter((f) => isThree(f.rel)).length;
  const { installed, version } = kitPlan;
  const moved = had && brings && (kitPlan.gone.length > 0 || kitPlan.files.some((f) => !isThree(f.rel) && (f.action === "add" || f.action === "update")));
  const behind = !brings && (!installed || later(version, installed));
  const lacks = kitLacks(path.join(to, "figure.tsx"), at.kit);
  emit({ ok: true, figure: name, dir: to, kit: at.kit, kitAdded: added, kitInstalled: brings ? version : installed, kitShipped: version, kitLacks: lacks, three: in3d }, opts.json, [
    `landed ${draft.id} as ${rel(to)}/`,
    ...(added && !had ? [`the kit was added: ${rel(at.kit)}/ (${added} files)`] : []),
    ...(tier && had ? [`the kit's 3D tier was added: ${rel(at.kit)}/three/ (${tier} files)`] : []),
    ...(moved ? [`the rest of the kit went from ${installed ?? "an unmarked copy"} to ${version} with it, for every figure here: look the others over`] : []),
    ...(behind ? [`the kit in ${rel(at.kit)}/ was left as it is (${installed ?? "an unmarked copy"}); the plugin ships ${version}: \`kit install\` updates it, for every figure here`] : []),
    ...(lacks.length ? [`the figure uses ${lacks.map((f) => `kit/${f}`).join(", ")}, which the kit here does not have: it will not draw until \`kit install\` is run`] : []),
    ...(in3d ? [THREE_NOTE] : []),
    "",
    "To show it in a page:",
    `  import ${pascal(name)} from "<path to>/${rel(to)}/figure";`,
    `  <${pascal(name)} />`,
    `To give a README its picture: \`still ${name}\``,
  ].join("\n"));
  return 0;
}
