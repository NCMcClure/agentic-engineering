// The .pptx builder: the one place pptxgenjs is imported. It runs from the
// installed copy in the plugin's data folder (pt setup --pptx), spawned by
// pt deck pptx with the spec as a file:
//
//   node write.mjs <spec.json> <out.pptx>
//
// The spec comes from scripts/lib/deck-pptx.mjs (planPptx). applySpec only
// calls the presentation object it is handed, so a test can drive it with a
// recording stand-in; main imports the library, builds, and writes. Every
// option object is copied before it is passed, since the library changes the
// objects it is given. Prints one JSON line, { ok, file } or { ok, error }.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const fresh = (value) => (value === undefined ? undefined : structuredClone(value));

/**
 * Build the presentation the spec describes on `pres`, a PptxGenJS instance.
 * @param {object} pres
 * @param {object} spec what planPptx returns
 * @returns {object} pres
 */
export function applySpec(pres, spec) {
  pres.defineLayout({ name: spec.layout.name, width: spec.layout.width, height: spec.layout.height });
  pres.layout = spec.layout.name;
  if (spec.title) pres.title = spec.title;
  if (spec.fonts) pres.theme = fresh(spec.fonts);
  for (const master of spec.masters ?? []) pres.defineSlideMaster(fresh(master));
  for (const section of spec.sections ?? []) pres.addSection(fresh(section));
  for (const s of spec.slides ?? []) {
    const slide = pres.addSlide({ masterName: s.master, ...(s.section ? { sectionTitle: s.section } : {}) });
    for (const op of s.ops) {
      switch (op.op) {
        case "text": slide.addText(fresh(op.text), fresh(op.options)); break;
        case "points": slide.addText(fresh(op.runs), fresh(op.options)); break;
        case "table": slide.addTable(fresh(op.rows), fresh(op.options)); break;
        case "chart": slide.addChart(op.type, fresh(op.data), fresh(op.options)); break;
        case "image": slide.addImage({ path: op.path, ...fresh(op.options) }); break;
        case "notes": slide.addNotes(op.text); break;
        default: throw new Error(`the spec has an op this builder does not know: ${JSON.stringify(op.op)}`);
      }
    }
  }
  return pres;
}

/** Read the spec, build with the library, write the file. Resolves to the exit code. */
export async function main(argv, { out = (s) => process.stdout.write(s) } = {}) {
  const [specFile, outFile] = argv;
  const say = (doc) => out(JSON.stringify(doc) + "\n");
  if (!specFile || !outFile) { say({ ok: false, error: "usage: node write.mjs <spec.json> <out.pptx>" }); return 2; }
  try {
    const spec = JSON.parse(fs.readFileSync(specFile, "utf8"));
    const { default: PptxGenJS } = await import("pptxgenjs");
    const pres = applySpec(new PptxGenJS(), spec);
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    const file = await pres.writeFile({ fileName: path.resolve(outFile), compression: true });
    say({ ok: true, file });
    return 0;
  } catch (e) {
    say({ ok: false, error: e?.message ?? String(e) });
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
